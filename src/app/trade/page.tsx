import { listGateCandidates } from "@/lib/gate-service";
import { getFlashSafetyStatus } from "@/lib/flash-service";
import { listPersistedFills, listPersistedOrders } from "@/lib/fills-store";
import { TradeView } from "@/components/trade-view";

export const dynamic = "force-dynamic";

export default async function TradePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; size?: string }>;
}) {
  const sp = await searchParams;
  const [{ candidates }, safety, initialOrders, initialFills] = await Promise.all([
    listGateCandidates(),
    Promise.resolve(getFlashSafetyStatus()),
    Promise.resolve(listPersistedOrders(undefined, 20)),
    Promise.resolve(listPersistedFills(12)),
  ]);

  const initialToken = typeof sp.token === "string" ? sp.token : "";
  const rawSize = Number(sp.size || "0");
  const initialSize = Number.isFinite(rawSize) && rawSize > 0 ? rawSize : 100;

  return (
    <TradeView
      initialCandidates={candidates}
      initialSafety={safety}
      initialOrders={initialOrders}
      initialFills={initialFills}
      initialToken={initialToken}
      initialSize={initialSize}
    />
  );
}
