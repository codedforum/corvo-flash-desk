import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { searchParamsToObject, withApiGuard } from "@/lib/api-handler";
import { getConfig } from "@/lib/config";
import { fetchCgJson } from "@/lib/gate-service";
import {
  getFlashSafetyStatus,
  getFlashSolanaQuote,
  getJupiterQuoteAndSimulate,
  WSOL_MINT,
} from "@/lib/flash-service";

export const dynamic = "force-dynamic";

const SimQuerySchema = z.object({
  token: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  usd: z.coerce.number().positive().max(100_000).optional().default(100),
  wallet: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/).optional(),
  slippageBps: z.coerce.number().int().min(10).max(2500).optional().default(150),
});

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = searchParamsToObject(request.nextUrl);
    const parsed = SimQuerySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Valid token and positive usd size required" },
        { status: 400 }
      );
    }

    const { token, usd, wallet, slippageBps } = parsed.data;
    const cfg = getConfig();
    const safety = getFlashSafetyStatus();
    if (safety.killSwitch) {
      return NextResponse.json({ error: "Kill switch is active." }, { status: 423 });
    }
    if (usd > cfg.FLASH_MAX_TRADE_USD) {
      return NextResponse.json(
        { error: `Size $${usd} exceeds per-trade cap ($${cfg.FLASH_MAX_TRADE_USD}).` },
        { status: 400 }
      );
    }

    const solPriceRes = await fetchCgJson<{
      data?: { attributes?: { token_prices?: Record<string, string> } };
    }>(`/onchain/simple/networks/solana/token_price/${WSOL_MINT}`);
    const solUsdRaw = Number(
      solPriceRes.data?.data?.attributes?.token_prices?.[WSOL_MINT] ?? 0
    );
    const solUsd = Number.isFinite(solUsdRaw) && solUsdRaw > 0 ? solUsdRaw : 150;
    const sol = usd / solUsd;
    const lamports = Math.max(100_000, Math.round(sol * 1_000_000_000));

    const [flashRes, jupRes] = await Promise.all([
      safety.configured
        ? getFlashSolanaQuote({
            targetAsset: token,
            contraAsset: WSOL_MINT,
            side: "buy",
            qtyUi: sol.toFixed(6),
            orderType: "market",
            maxSlippageBps: slippageBps,
            funderAddress: wallet,
          })
        : Promise.resolve({ ok: false as const, status: 503, error: "Not configured" }),
      getJupiterQuoteAndSimulate({
        inputMint: WSOL_MINT,
        outputMint: token,
        amountAtomic: String(lamports),
        slippageBps,
        walletAddress: wallet,
      }),
    ]);

    if (!flashRes.ok && !jupRes.ok) {
      return NextResponse.json(
        { error: `Simulation unavailable (${jupRes.error})` },
        { status: 502 }
      );
    }

    const flashImpact = flashRes.ok
      ? (flashRes.data.estimatedPriceImpact ?? flashRes.data.priceImpact)
      : null;

    return NextResponse.json({
      route: flashRes.ok ? "definitive-flash" : jupRes.ok ? jupRes.data.route : "jupiter",
      venue: flashRes.ok ? "definitive-flash" : "jupiter",
      impact: flashImpact != null
        ? Number(flashImpact)
        : jupRes.ok
        ? jupRes.data.priceImpactPct
        : 0,
      units: jupRes.ok ? jupRes.data.unitsConsumed : null,
      simErr: jupRes.ok ? jupRes.data.simErr : null,
      tx: jupRes.ok ? jupRes.data.swapTransaction : null,
      sol: Number(sol.toFixed(6)),
      solUsd,
      flashQuoteId: flashRes.ok ? flashRes.data.quoteId ?? null : null,
      flashOutAmount: flashRes.ok ? flashRes.data.to?.amount ?? null : null,
      jupOutAmount: jupRes.ok ? jupRes.data.outAmount : null,
    });
  });
}
