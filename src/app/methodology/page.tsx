import { Suspense } from "react";
import { MethodologyView } from "@/components/methodology-view";
import { DashboardSkeleton, TerminalErrorState } from "@/components/status-states";
import { getMethodologyData } from "@/lib/gate-service";

export const dynamic = "force-dynamic";

async function MethodologyLoader() {
  try {
    const data = await getMethodologyData();
    return <MethodologyView data={data} />;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to load methodology";
    return <TerminalErrorState title="Methodology Load Error" message={msg} />;
  }
}

export default function MethodologyPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <MethodologyLoader />
    </Suspense>
  );
}
