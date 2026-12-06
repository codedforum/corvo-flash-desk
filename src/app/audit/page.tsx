import type { Metadata } from "next";
import { Suspense } from "react";
import { AuditView, type AuditTab } from "@/components/audit-view";
import { DashboardSkeleton } from "@/components/status-states";
import { listGateCandidates } from "@/lib/gate-service";
import { SolanaBase58Schema } from "@/lib/study-schemas";
import { getWalletRank } from "@/lib/study-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Wallet Fill Audit, 1s Grader & Cohort Rank | Corvo Flash",
  description:
    "Audit any Solana wallet's swaps against CoinGecko minute candles, grade single fills against the 1-second candle, and check cohort PnL percentiles.",
  alternates: {
    canonical: "/audit",
  },
  openGraph: {
    title: "Wallet Fill Audit, 1s Grader & Cohort Rank | Corvo Flash",
    description:
      "Measure execution cost in bps across wallets and single Solana transactions using CoinGecko candles and Solana RPC.",
    url: "https://corvoflash.xyz/audit",
  },
};

const VALID_LIMITS = new Set([6, 12, 18, 25]);

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    wallet?: string;
    address?: string;
    limit?: string;
    pool?: string;
    sig?: string;
    paid?: string;
  }>;
}) {
  const params = await searchParams;
  const rawWallet = (params.wallet ?? params.address ?? "").trim();
  const parsedWallet = rawWallet ? SolanaBase58Schema.safeParse(rawWallet) : null;
  const validWallet = parsedWallet?.success ? parsedWallet.data : undefined;

  const parsedLimit = Number(params.limit);
  const initialLimit = VALID_LIMITS.has(parsedLimit) ? parsedLimit : 6;

  const initialTab: AuditTab =
    params.tab === "fill" || params.sig
      ? "fill"
      : params.tab === "rank"
      ? "rank"
      : "wallet";

  const [{ candidates }, rankData] = await Promise.all([
    listGateCandidates().catch(() => ({ candidates: [] })),
    getWalletRank(validWallet),
  ]);

  const initialPool = (params.pool ?? "").trim() || candidates[0]?.pool || "";
  const initialSig = (params.sig ?? "").trim();
  const initialPaid = (params.paid ?? "").trim();

  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <AuditView
        initialTab={initialTab}
        initialWallet={rawWallet}
        initialLimit={initialLimit}
        initialPool={initialPool}
        initialSig={initialSig}
        initialPaid={initialPaid}
        initialRankData={rankData}
      />
    </Suspense>
  );
}
