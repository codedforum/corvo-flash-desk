import { Suspense } from "react";
import { GateView } from "@/components/gate-view";
import { DashboardSkeleton, TerminalErrorState } from "@/components/status-states";
import { listGateCandidates } from "@/lib/gate-service";

export const dynamic = "force-dynamic";

async function GateLoader({
  token,
  pool,
  sig,
}: {
  token?: string;
  pool?: string;
  sig?: string;
}) {
  try {
    const { candidates, fetchedAt } = await listGateCandidates();
    return (
      <GateView
        initialCandidates={candidates}
        initialFetchedAt={fetchedAt}
        initialToken={token}
        initialPool={pool}
        initialSig={sig}
      />
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to initialize pre-trade gate";
    return <TerminalErrorState title="Gate Initialization Error" message={msg} />;
  }
}

export default async function GatePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; pool?: string; sig?: string }>;
}) {
  const params = await searchParams;
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <GateLoader token={params.token} pool={params.pool} sig={params.sig} />
    </Suspense>
  );
}
