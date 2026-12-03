import { Suspense } from "react";
import { AutopsyView } from "@/components/autopsy-view";
import { DashboardSkeleton, TerminalErrorState } from "@/components/status-states";
import { getAutopsyDetail, listAutopsyTokens } from "@/lib/autopsy-service";
import { SolanaBase58Schema } from "@/lib/study-schemas";

export const dynamic = "force-dynamic";

async function AutopsyLoader({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  try {
    const raw = await searchParams;
    const list = await listAutopsyTokens(false);
    const requestedPool = typeof raw.pool === "string" ? raw.pool.trim() : "";
    const parsedPool = requestedPool ? SolanaBase58Schema.safeParse(requestedPool) : null;

    const targetPool =
      parsedPool?.success && list.tokens.some((t) => t.pool === parsedPool.data)
        ? parsedPool.data
        : list.tokens[0]?.pool ?? null;

    const detailRes = targetPool
      ? await getAutopsyDetail(targetPool, false).catch(() => null)
      : null;

    return (
      <AutopsyView
        initialTokens={list.tokens}
        initialDetail={detailRes?.data ?? null}
        initialGenerated={list.generated}
      />
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to load Autopsy";
    return <TerminalErrorState message={msg} />;
  }
}

export default function AutopsyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <AutopsyLoader searchParams={searchParams} />
    </Suspense>
  );
}
