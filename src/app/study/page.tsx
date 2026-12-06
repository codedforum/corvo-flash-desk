import type { Metadata } from "next";
import { Suspense } from "react";
import { ResearchLabView, ResearchViewTab } from "@/components/research-lab-view";
import { DashboardSkeleton, TerminalErrorState } from "@/components/status-states";
import { getAutopsyDetail, listAutopsyTokens } from "@/lib/autopsy-service";
import { SolanaBase58Schema, StudyMatrixQuerySchema } from "@/lib/study-schemas";
import { getStudyMatrix, getStudyOverview } from "@/lib/study-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "488-Launch Lab | Corvo Flash",
  description:
    "Explore the 488-launch Solana wallet matrix (3,484 wallets across cohorts A, B, C), profit concentration distribution, and 30-second pool autopsies.",
  alternates: { canonical: "/study" },
  openGraph: {
    title: "488-Launch Lab | Corvo Flash",
    description:
      "Cohort A/B/C wallet persistence matrix and 30-second dead-token drawdown autopsies powered by CoinGecko Onchain API.",
    url: "/study",
  },
};

async function StudyLoader({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  try {
    const raw = await searchParams;
    const flat: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === "string") flat[k] = v;
    }

    const parsed = StudyMatrixQuerySchema.safeParse(flat);
    const opts = parsed.success
      ? parsed.data
      : { cohort: "all" as const, filter: "all" as const, search: "", token: "", page: 1, perPage: 25 };

    const walletParsed = flat.wallet ? SolanaBase58Schema.safeParse(flat.wallet) : null;
    const initialView: ResearchViewTab = flat.view === "autopsy" ? "autopsy" : "matrix";

    const overview = getStudyOverview();
    const matrix = getStudyMatrix({
      cohort: opts.cohort,
      filter: opts.filter,
      search: opts.search,
      token: opts.token,
      page: opts.page,
      perPage: 25,
      selectedWallet: walletParsed?.success ? walletParsed.data : undefined,
    });

    const autopsyList = await listAutopsyTokens(false);
    const requestedPool = flat.pool ? flat.pool.trim() : "";
    const parsedPool = requestedPool ? SolanaBase58Schema.safeParse(requestedPool) : null;
    const targetPool =
      parsedPool?.success && autopsyList.tokens.some((t) => t.pool === parsedPool.data)
        ? parsedPool.data
        : autopsyList.tokens[0]?.pool ?? null;

    const detailRes = targetPool
      ? await getAutopsyDetail(targetPool, false).catch(() => null)
      : null;

    return (
      <ResearchLabView
        overview={overview}
        matrixData={matrix}
        autopsyTokens={autopsyList.tokens}
        autopsyDetail={detailRes?.data ?? null}
        initialView={initialView}
        initialPool={targetPool}
      />
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to load 488-Launch Lab";
    return <TerminalErrorState message={msg} />;
  }
}

export default function StudyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <StudyLoader searchParams={searchParams} />
    </Suspense>
  );
}
