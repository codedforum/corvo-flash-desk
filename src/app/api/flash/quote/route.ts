import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withApiGuard } from "@/lib/api-handler";
import { serverCache } from "@/lib/cache";
import { getConfig } from "@/lib/config";
import {
  getFlashSafetyStatus,
  getFlashSolanaQuote,
  getJupiterQuoteAndSimulate,
  USDC_SOL_MINT,
  WSOL_MINT,
} from "@/lib/flash-service";
import { fetchCgJson } from "@/lib/gate-service";

export const dynamic = "force-dynamic";

const QuoteBodySchema = z.object({
  token: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  side: z.enum(["buy", "sell"]).optional().default("buy"),
  sizeUsd: z.coerce.number().positive().max(100_000),
  orderType: z.enum(["market", "limit"]).optional().default("market"),
  maxSlippageBps: z.coerce.number().int().min(10).max(2500).optional().default(150),
  limitNotionalPrice: z.string().optional(),
  funderAddress: z
    .string()
    .regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
    .optional(),
  qtyAtomicOverride: z.string().regex(/^\d{1,20}$/).optional(),
  qtyUiOverride: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  tokenDecimals: z.coerce.number().int().min(0).max(18).optional(),
});

async function getTokenUsdMetaCached(
  mint: string
): Promise<{ priceUsd: number; decimals: number }> {
  const { data } = await serverCache.getOrFetch(
    `flash:tok-meta:${mint}`,
    30_000,
    async () => {
      const [pRes, iRes] = await Promise.all([
        fetchCgJson<{
          data?: { attributes?: { token_prices?: Record<string, string> } };
        }>(`/onchain/simple/networks/solana/token_price/${encodeURIComponent(mint)}`),
        mint === WSOL_MINT
          ? Promise.resolve(null)
          : fetchCgJson<{
              data?: { attributes?: { decimals?: number; price_usd?: string } };
            }>(`/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/info`),
      ]);
      const pRaw =
        Number(pRes.data?.data?.attributes?.token_prices?.[mint] ?? 0) ||
        Number(iRes?.data?.data?.attributes?.price_usd ?? 0);
      const dec =
        mint === WSOL_MINT
          ? 9
          : Number(iRes?.data?.data?.attributes?.decimals ?? 6);
      return {
        priceUsd: Number.isFinite(pRaw) && pRaw > 0 ? pRaw : mint === WSOL_MINT ? 150 : 0,
        decimals: Number.isInteger(dec) && dec >= 0 && dec <= 18 ? dec : 6,
      };
    },
    { allowStaleOnError: true }
  );
  return data;
}

export async function POST(request: NextRequest) {
  return withApiGuard(request, async () => {
    const rawBody = await request.json().catch(() => ({}));
    const parsed = QuoteBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid quote parameters", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const cfg = getConfig();
    const safety = getFlashSafetyStatus();

    if (safety.killSwitch) {
      return NextResponse.json(
        { error: "Kill switch is active. Quoting for execution is halted.", safety },
        { status: 423 }
      );
    }

    if (input.sizeUsd > safety.maxTradeUsd) {
      return NextResponse.json(
        {
          error: `Requested $${input.sizeUsd} exceeds server per-trade cap ($${safety.maxTradeUsd}).`,
          safety,
        },
        { status: 400 }
      );
    }

    if (input.maxSlippageBps > safety.maxSlippageBps) {
      return NextResponse.json(
        {
          error: `Requested ${input.maxSlippageBps} bps exceeds max slippage cap (${safety.maxSlippageBps} bps).`,
          safety,
        },
        { status: 400 }
      );
    }

    const isBuy = input.side === "buy";
    const targetAsset = input.token;
    const contraAsset = targetAsset === WSOL_MINT ? USDC_SOL_MINT : WSOL_MINT;
    const isUsdcContra = contraAsset === USDC_SOL_MINT;

    const [solMeta, tokMeta] = await Promise.all([
      getTokenUsdMetaCached(WSOL_MINT),
      targetAsset === WSOL_MINT ? Promise.resolve(null) : getTokenUsdMetaCached(input.token),
    ]);
    const solUsd = solMeta.priceUsd > 0 ? solMeta.priceUsd : 150;
    const solAmount = input.sizeUsd / solUsd;

    let qtyUi: string;
    let qtyAtomic: string;
    let decimalsUsed: number;

    if (isBuy) {
      if (isUsdcContra) {
        decimalsUsed = 6;
        qtyUi = input.qtyUiOverride ?? input.sizeUsd.toFixed(2);
        const microUsdc = Math.max(10_000, Math.round(Number(qtyUi) * 1_000_000));
        qtyAtomic = input.qtyAtomicOverride ?? String(microUsdc);
      } else {
        decimalsUsed = 9;
        qtyUi = input.qtyUiOverride ?? solAmount.toFixed(6);
        const lamports = Math.max(100_000, Math.round(Number(qtyUi) * 1_000_000_000));
        qtyAtomic = input.qtyAtomicOverride ?? String(lamports);
      }
    } else {
      decimalsUsed =
        input.tokenDecimals ?? (targetAsset === WSOL_MINT ? 9 : tokMeta?.decimals ?? 6);
      if (input.qtyUiOverride && Number(input.qtyUiOverride) > 0) {
        qtyUi = input.qtyUiOverride;
      } else {
        const tp = targetAsset === WSOL_MINT ? solUsd : (tokMeta?.priceUsd ?? 0);
        if (!(tp > 0)) {
          return NextResponse.json(
            { error: "Could not resolve live token price for USD sell sizing. Enter exact token quantity." },
            { status: 400 }
          );
        }
        qtyUi = (input.sizeUsd / tp).toFixed(Math.min(6, decimalsUsed));
      }
      const rawAtoms = Math.max(1, Math.round(Number(qtyUi) * Math.pow(10, decimalsUsed)));
      qtyAtomic = input.qtyAtomicOverride ?? String(rawAtoms);
    }

    const [flashRes, jupRes] = await Promise.all([
      safety.configured
        ? getFlashSolanaQuote({
            targetAsset,
            contraAsset,
            side: input.side,
            qtyUi,
            orderType: input.orderType,
            maxSlippageBps: input.maxSlippageBps,
            funderAddress: input.funderAddress,
            limitNotionalPrice: input.limitNotionalPrice,
          })
        : Promise.resolve({
            ok: false as const,
            status: 503,
            error: "Flash key unavailable",
          }),
      input.orderType === "market"
        ? getJupiterQuoteAndSimulate({
            inputMint: isBuy ? contraAsset : targetAsset,
            outputMint: isBuy ? targetAsset : contraAsset,
            amountAtomic: qtyAtomic,
            slippageBps: input.maxSlippageBps,
            walletAddress: input.funderAddress,
          })
        : Promise.resolve({
            ok: false as const,
            error: "Limit orders require Definitive Flash venue.",
          }),
    ]);

    if (!flashRes.ok && !jupRes.ok) {
      return NextResponse.json(
        {
          error: `No live quote available. Flash: ${flashRes.error}; Jupiter: ${jupRes.error}`,
          flashError: flashRes.error,
          jupiterError: jupRes.error,
          safety,
        },
        { status: 502 }
      );
    }

    const flashData = flashRes.ok ? flashRes.data : null;
    const feeNotional = Number(
      flashData?.fees?.estimatedFeeNotional ??
        flashData?.estimatedFee?.notional ??
        flashData?.fee?.notional ??
        0
    );
    const impactRaw =
      flashData?.estimatedPriceImpact ?? flashData?.priceImpact ?? null;
    const impactPct =
      impactRaw != null && Number.isFinite(Number(impactRaw))
        ? Number(impactRaw) * 100
        : jupRes.ok
        ? jupRes.data.priceImpactPct * 100
        : null;
    const combinedSetupIxs = [
      ...(Array.isArray(flashData?.wrap?.svmInstructions)
        ? flashData.wrap.svmInstructions
        : []),
      ...(Array.isArray(flashData?.svm?.ataSetupIxs)
        ? flashData.svm.ataSetupIxs
        : []),
    ];

    const outDecimals = isBuy
      ? targetAsset === WSOL_MINT
        ? 9
        : input.tokenDecimals ?? tokMeta?.decimals ?? 6
      : isUsdcContra
      ? 6
      : 9;
    const jupOutNum =
      jupRes.ok && jupRes.data.outAmount
        ? Number(jupRes.data.outAmount) / Math.pow(10, outDecimals)
        : null;
    const jupOutUi =
      jupOutNum != null && Number.isFinite(jupOutNum)
        ? jupOutNum.toLocaleString("en-US", {
            maximumFractionDigits: outDecimals > 4 ? 4 : 6,
          })
        : null;

    const flashOutNum =
      flashData?.to?.amount && Number.isFinite(Number(flashData.to.amount))
        ? Number(flashData.to.amount)
        : null;
    const flashOutUi =
      flashOutNum != null
        ? flashOutNum.toLocaleString("en-US", {
            maximumFractionDigits: outDecimals > 4 ? 4 : 6,
          })
        : flashData?.to?.amount ?? null;

    const bestVenue: "definitive-flash" | "jupiter" =
      flashData && jupRes.ok && flashOutNum != null && jupOutNum != null
        ? flashOutNum >= jupOutNum
          ? "definitive-flash"
          : "jupiter"
        : flashData
        ? "definitive-flash"
        : "jupiter";

    const flashEntry = {
      venue: "definitive-flash" as const,
      label: "Definitive Flash",
      available: Boolean(flashData),
      isBest: bestVenue === "definitive-flash",
      outUi: flashOutUi,
      outNum: flashOutNum,
      feeBps: cfg.FLASH_FEE_BPS,
      estimatedFeeUsd: flashData && Number.isFinite(feeNotional) ? feeNotional : null,
      impactPct:
        flashData && impactRaw != null && Number.isFinite(Number(impactRaw))
          ? Number(impactRaw) * 100
          : null,
      routeLabel: flashData ? "Definitive Flash Intent" : null,
      unitsConsumed: null as number | null,
      needsSetup: Boolean(
        flashData?.svm?.delegateIx || combinedSetupIxs.length > 0
      ),
      simWarning: null as string | null,
      error: flashRes.ok ? null : flashRes.error,
    };

    const jupiterEntry = {
      venue: "jupiter" as const,
      label: "Jupiter Aggregator",
      available: jupRes.ok,
      isBest: bestVenue === "jupiter",
      outUi: jupOutUi,
      outNum: jupOutNum,
      feeBps: 0,
      estimatedFeeUsd: null as number | null,
      impactPct: jupRes.ok ? jupRes.data.priceImpactPct * 100 : null,
      routeLabel: jupRes.ok ? jupRes.data.route : null,
      unitsConsumed: jupRes.ok ? jupRes.data.unitsConsumed : null,
      needsSetup: false,
      simWarning: jupRes.ok ? jupRes.data.simWarning ?? null : null,
      error: jupRes.ok ? null : jupRes.error,
    };

    const rankedRoutes = [flashEntry, jupiterEntry].sort((a, b) => {
      if (a.isBest !== b.isBest) return a.isBest ? -1 : 1;
      if (a.available !== b.available) return a.available ? -1 : 1;
      return (b.outNum ?? 0) - (a.outNum ?? 0);
    });

    return NextResponse.json({
      venue: bestVenue,
      isPreviewQuote: !input.funderAddress,
      orderType: input.orderType,
      side: input.side,
      token: input.token,
      contraAsset,
      solUsd,
      solIn: isBuy && !isUsdcContra ? Number(Number(qtyUi).toFixed(6)) : 0,
      qtyUi,
      qtyAtomic,
      decimals: decimalsUsed,
      outDecimals,
      slippageBps: input.maxSlippageBps,
      feeBps: cfg.FLASH_FEE_BPS,
      rankedRoutes,
      flash: flashData
        ? {
            ok: true,
            quoteId: flashData.quoteId ?? null,
            routeLabel: "definitive-flash",
            targetAsset: flashData.targetAsset ?? targetAsset,
            contraAsset: flashData.contraAsset ?? contraAsset,
            from: flashData.from ?? null,
            to: flashData.to ?? null,
            estimatedFeeUsd: Number.isFinite(feeNotional) ? feeNotional : null,
            priceImpactPct: impactPct,
            needsSetup: Boolean(
              flashData.svm?.delegateIx || combinedSetupIxs.length > 0
            ),
            hasSponsoredUnlimitedOnly: Boolean(
              flashData.svm?.sponsoredDelegateTx && !flashData.svm?.delegateIx
            ),
            svm: flashData.svm
              ? {
                  ...flashData.svm,
                  ataSetupIxs: combinedSetupIxs,
                }
              : null,
          }
        : {
            ok: false,
            error: flashRes.ok ? null : flashRes.error,
          },
      jupiter: jupRes.ok
        ? { ...jupRes.data, outUi: jupOutUi }
        : { ok: false, error: jupRes.error },
      safety,
    });
  });
}
