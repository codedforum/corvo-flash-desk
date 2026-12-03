import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import {
  getFlashWalletBalances,
  getSolanaWalletRpcPortfolio,
  listFlashDelegations,
  WSOL_MINT,
} from "@/lib/flash-service";

export const dynamic = "force-dynamic";

export interface PortfolioHoldingRow {
  mint: string;
  symbol: string;
  balance: number;
  decimals: number;
  usdValue: number | null;
  priceChange24hPct: number | null;
  imageUrl: string | null;
  isNative: boolean;
  source: "flash-rpc" | "flash" | "solana-rpc";
  tokenAccount?: string;
}

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const wallet = request.nextUrl.searchParams.get("wallet")?.trim() || "";
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) {
      return NextResponse.json(
        { error: "Valid Solana wallet address required." },
        { status: 400 }
      );
    }

    const [flashRes, rpcData, delegations] = await Promise.all([
      getFlashWalletBalances(wallet),
      getSolanaWalletRpcPortfolio(wallet),
      listFlashDelegations(wallet).catch(() => []),
    ]);

    const byMint = new Map<string, PortfolioHoldingRow>();

    if (rpcData.nativeSol > 0 || !flashRes.ok) {
      byMint.set(WSOL_MINT, {
        mint: WSOL_MINT,
        symbol: "SOL",
        balance: rpcData.nativeSol,
        decimals: 9,
        usdValue: null,
        priceChange24hPct: null,
        imageUrl: null,
        isNative: true,
        source: "solana-rpc",
      });
    }

    for (const h of rpcData.holdings) {
      byMint.set(h.mint, {
        mint: h.mint,
        symbol: h.mint.slice(0, 4),
        balance: h.amountUi,
        decimals: h.decimals,
        usdValue: null,
        priceChange24hPct: null,
        imageUrl: null,
        isNative: false,
        source: "solana-rpc",
        tokenAccount: h.tokenAccount,
      });
    }

    const flashBalances = flashRes.ok ? flashRes.data?.balances ?? [] : [];
    for (const fb of flashBalances) {
      if (fb.chain !== "solana" || !fb.address) continue;
      const balNum = Number(fb.balance ?? 0);
      const usdNum = fb.notional != null ? Number(fb.notional) : null;
      const chgFrac = fb.priceChange24h != null ? Number(fb.priceChange24h) : null;
      const existing = byMint.get(fb.address);
      if (existing) {
        existing.symbol = fb.symbol || existing.symbol;
        existing.balance = balNum > 0 ? balNum : existing.balance;
        existing.usdValue = Number.isFinite(usdNum) ? usdNum : existing.usdValue;
        existing.priceChange24hPct =
          chgFrac !== null && Number.isFinite(chgFrac)
            ? Number((chgFrac * 100).toFixed(2))
            : existing.priceChange24hPct;
        existing.imageUrl = fb.imageUrl || existing.imageUrl;
        existing.source = "flash-rpc";
      } else {
        byMint.set(fb.address, {
          mint: fb.address,
          symbol: fb.symbol || "TOKEN",
          balance: balNum,
          decimals: Number(fb.tokenDecimals ?? 9),
          usdValue: Number.isFinite(usdNum) ? usdNum : null,
          priceChange24hPct:
            chgFrac !== null && Number.isFinite(chgFrac) ? Number((chgFrac * 100).toFixed(2)) : null,
          imageUrl: fb.imageUrl || null,
          isNative: Boolean(fb.isNative),
          source: "flash",
        });
      }
    }

    const tokens = Array.from(byMint.values()).sort((a, b) => {
      if (a.isNative && !b.isNative) return -1;
      if (!a.isNative && b.isNative) return 1;
      return (b.usdValue ?? 0) - (a.usdValue ?? 0);
    });

    const totalUsd = tokens.reduce(
      (sum, t) => sum + (t.usdValue != null && Number.isFinite(t.usdValue) ? t.usdValue : 0),
      0
    );

    return NextResponse.json({
      wallet,
      nativeSol: rpcData.nativeSol,
      totalUsd: Number(totalUsd.toFixed(2)),
      tokens,
      delegationsCount: delegations.length,
      sources: [
        "Solana RPC (getBalance & SPL/Token-2022)",
        ...(flashRes.ok ? ["Definitive Flash /balances"] : []),
      ],
    });
  });
}
