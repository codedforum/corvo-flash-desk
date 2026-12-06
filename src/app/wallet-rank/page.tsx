import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function WalletRankRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const address =
    typeof raw.address === "string"
      ? raw.address.trim()
      : typeof raw.wallet === "string"
      ? raw.wallet.trim()
      : "";
  const q = new URLSearchParams({ tab: "rank" });
  if (address) q.set("wallet", address);
  redirect(`/audit?${q.toString()}`);
}
