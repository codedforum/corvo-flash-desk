import { Suspense } from "react";
import { DashboardSkeleton, TerminalErrorState } from "@/components/status-states";
import { StudyView } from "@/components/study-view";
import { SolanaBase58Schema, StudyMatrixQuerySchema } from "@/lib/study-schemas";
import { getStudyMatrix } from "@/lib/study-service";

export const dynamic = "force-dynamic";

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

    const matrix = getStudyMatrix({
      cohort: opts.cohort,
      filter: opts.filter,
      search: opts.search,
      token: opts.token,
      page: opts.page,
      perPage: 25,
      selectedWallet: walletParsed?.success ? walletParsed.data : undefined,
    });

    return <StudyView initialData={matrix} />;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to load study matrix";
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
