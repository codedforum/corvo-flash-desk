import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function GateRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; pool?: string; sig?: string }>;
}) {
  const params = await searchParams;
  if (params.sig || params.pool) {
    const q = new URLSearchParams({ tab: "fill" });
    if (params.pool) q.set("pool", params.pool);
    if (params.sig) q.set("sig", params.sig);
    redirect(`/audit?${q.toString()}`);
  }
  const q = new URLSearchParams({ panel: "gate" });
  if (params.token) q.set("token", params.token);
  redirect(`/trade?${q.toString()}`);
}
