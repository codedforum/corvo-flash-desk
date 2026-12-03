import { Suspense } from "react";
import { OverviewView } from "@/components/overview-view";
import { TradeDeskShowcase } from "@/components/trade-desk-showcase";
import { DashboardSkeleton, TerminalErrorState } from "@/components/status-states";
import { getStudyOverview } from "@/lib/study-service";

export const dynamic = "force-dynamic";

function OverviewLoader() {
  try {
    const overview = getStudyOverview();
    return <OverviewView initialData={overview} />;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to load Corvo Flash overview";
    return (
      <div className="space-y-5">
        <TradeDeskShowcase />
        <TerminalErrorState message={`${msg}. The cohort study needs data/study.json: run node scripts/collect.mjs 80 4.`} />
      </div>
    );
  }
}

export default function HomePage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <OverviewLoader />
    </Suspense>
  );
}
