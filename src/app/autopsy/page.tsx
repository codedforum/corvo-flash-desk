import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function AutopsyRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const pool = typeof raw.pool === "string" ? raw.pool.trim() : "";
  const q = new URLSearchParams({ view: "autopsy" });
  if (pool) q.set("pool", pool);
  redirect(`/study?${q.toString()}`);
}
