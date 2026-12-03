import { Suspense } from "react";
import { DashboardSkeleton, TerminalErrorState } from "@/components/status-states";
import { WalletRankView } from "@/components/wallet-rank-view";
import { SolanaBase58Schema } from "@/lib/study-schemas";
import { getWalletRank } from "@/lib/study-service";

export const dynamic = "force-dynamic";

async function WalletRankLoader({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  try {
    const raw = await searchParams;
    const rawAddress = typeof raw.address === "string" ? raw.address.trim() : "";
    const parsed = rawAddress ? SolanaBase58Schema.safeParse(rawAddress) : null;
    const validAddress = parsed?.success ? parsed.data : undefined;

    const data = await getWalletRank(validAddress);
    return <WalletRankView initialData={data} initialAddress={rawAddress} />;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to load wallet rank";
    return <TerminalErrorState message={msg} />;
  }
}

export default function WalletRankPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <WalletRankLoader searchParams={searchParams} />
    </Suspense>
  );
}
