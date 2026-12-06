import type { Metadata } from "next";
import { listGateCandidates } from "@/lib/gate-service";
import { getFlashSafetyStatus } from "@/lib/flash-service";
import { listPersistedFills, listPersistedOrders } from "@/lib/fills-store";
import { TradeView } from "@/components/trade-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Trade Desk & Pre-Trade Gate | Corvo Flash",
  description:
    "Solana execution terminal with live CoinGecko OHLCV, deterministic 7-rule pre-trade risk gate, Jupiter vs Definitive Flash routing, and Demo Paper Mode.",
  alternates: {
    canonical: "/trade",
  },
  openGraph: {
    title: "Trade Desk & Pre-Trade Gate | Corvo Flash",
    description:
      "Execute Solana swaps behind a 7-rule CoinGecko risk gate with dual route quotes, safety caps, and Demo Paper Mode.",
    url: "https://corvoflash.xyz/trade",
  },
};

export default async function TradePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; size?: string; panel?: string }>;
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
  const initialGateOpen = sp.panel === "gate";

  return (
    <TradeView
      initialCandidates={candidates}
      initialSafety={safety}
      initialOrders={initialOrders}
      initialFills={initialFills}
      initialToken={initialToken}
      initialSize={initialSize}
      initialGateOpen={initialGateOpen}
    />
  );
}
