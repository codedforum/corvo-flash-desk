import type { Metadata } from "next";
import { Suspense } from "react";
import { OverviewView } from "@/components/overview-view";
import { TradeDeskShowcase } from "@/components/trade-desk-showcase";
import { DashboardSkeleton, TerminalErrorState } from "@/components/status-states";
import { getStudyOverview } from "@/lib/study-service";
import { getStudyEngineTelemetry } from "@/lib/study-sync";
import { listProofFills } from "@/lib/proof-fills";
import { ProofFillsStrip } from "@/components/proof-fills";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Corvo Flash | Solana Pre-Trade Gate, Trade Desk & Fill Grader",
  description:
    "Gate young Solana pools against live CoinGecko rules before signing, route swaps with safety caps, and grade every fill against the 1-second candle.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "Corvo Flash | Solana Pre-Trade Gate, Trade Desk & Fill Grader",
    description:
      "Gate Solana launches against live CoinGecko rules, preview Jupiter and Definitive Flash routes with caps, and grade every execution fill.",
    url: "https://corvoflash.xyz/",
  },
};

const SOFTWARE_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Corvo Flash",
  applicationCategory: "FinanceApplication",
  operatingSystem: "Web",
  url: "https://corvoflash.xyz",
  description:
    "Non-custodial Solana DEX terminal with deterministic CoinGecko pre-trade risk gating, dual route quoting, and 1-second execution fill grading.",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
};

async function OverviewLoader() {
  let proof = { fills: [] as Awaited<ReturnType<typeof listProofFills>>["fills"], total: 0 };
  try {
    proof = listProofFills(6);
  } catch {
    proof = { fills: [], total: 0 };
  }
  try {
    await getStudyEngineTelemetry(false).catch(() => null);
    const overview = getStudyOverview();
    return <OverviewView initialData={overview} proofFills={proof.fills} proofTotal={proof.total} />;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to load Corvo Flash overview";
    return (
      <div className="space-y-5">
        <ProofFillsStrip fills={proof.fills} total={proof.total} />
        <TradeDeskShowcase />
        <TerminalErrorState message={`${msg}. The cohort study needs data/study.json: run node scripts/collect.mjs 80 4.`} />
      </div>
    );
  }
}

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SOFTWARE_JSON_LD) }}
      />
      <Suspense fallback={<DashboardSkeleton />}>
        <OverviewLoader />
      </Suspense>
    </>
  );
}
