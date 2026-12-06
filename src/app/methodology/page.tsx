import type { Metadata } from "next";
import { Suspense } from "react";
import { MethodologyView } from "@/components/methodology-view";
import { DashboardSkeleton, TerminalErrorState } from "@/components/status-states";
import { getMethodologyData } from "@/lib/gate-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Methodology & Stated Limits | Corvo Flash",
  description:
    "Pre-trade Gate thresholds, honest 1-second reference price math, infrastructure bot filters, and server-side CoinGecko Analyst caching rules.",
  alternates: { canonical: "/methodology" },
  openGraph: {
    title: "Methodology & Stated Limits | Corvo Flash",
    description:
      "Pre-trade Gate thresholds, honest 1-second reference price math, and infrastructure bot filters.",
    url: "/methodology",
  },
};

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
