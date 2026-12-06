import "server-only";
import { listPersistedFills } from "./fills-store";
import { getConfig } from "./config";
import { cleanSymbol, mergeProofFills, type ProofFillRow } from "../../lib/proof-fills.mjs";

export interface ProofFill {
  sig: string;
  pool: string;
  symbol: string;
  side: "buy" | "sell";
  bps: number;
  grade: string;
  gradedAt: string;
  gradeHref: string;
  txUrl: string;
  reference: string;
}

// The two fills the README names. They are seeds, not the list: once the store has them the store
// wins, and every new graded fill joins ahead of them because the strip sorts by graded time.
const SEEDS = [
  {
    sig: "2eYs6mEQ7iU899ERe2r956sCnHkYRyZ5REccsuR1naQzqtxT65oRoS7qjqN9qZiBWZn52nsXyT9njCCNJSH2LQmD",
    pool: "G9gb8MqiSaCJVASckYeK6hw8v4qfwX8ma2Mpywn2qas1",
    symbol: "BLZE",
    side: "sell",
    bps: 60,
    grade: "B",
    gradedAt: "2026-12-03T18:07:00.000Z",
    referenceSource: "previous_1s_candle",
  },
  {
    sig: "f9k3rSjNrezrJzGds32Zhz6unGYWPyGZFSKPs7DY91zJF6TDqbJEmxSF1g7QJDXD5LejnwhVYucrFWZJdPaz6h9",
    pool: "4DRwovSL7X4gWN94CrZQrDvgY2ytdMveWDHQU6LEGWg3",
    symbol: "PENGU",
    side: "sell",
    bps: -16,
    grade: "A",
    gradedAt: "2026-12-03T18:04:00.000Z",
    referenceSource: "peer_trades_same_second",
  },
];

// Fills graded before the sell-name fix stored the quote asset. The signature is definitive.
const KNOWN_SYMBOLS: Record<string, string> = {
  f9k3rSjNrezrJzGds32Zhz6unGYWPyGZFSKPs7DY91zJF6TDqbJEmxSF1g7QJDXD5LejnwhVYucrFWZJdPaz6h9: "PENGU",
};

function referenceLabel(source: string | undefined): string {
  if (source === "peer_trades_same_second") return "same-second peers";
  if (source === "previous_1s_candle") return "prior 1s candle";
  return "peer reference";
}

export interface ProofFillsResult {
  fills: ProofFill[];
  total: number;
}

export function listProofFills(limit = 6): ProofFillsResult {
  const cfg = getConfig();
  const txBase = cfg.SOLANA_EXPLORER_TX_BASE.replace(/\/+$/, "");

  let stored: Array<Record<string, unknown>> = [];
  try {
    stored = listPersistedFills(50) as unknown as Array<Record<string, unknown>>;
  } catch {
    stored = [];
  }

  const rows = stored.map((f) => ({
    ...f,
    side: f.kind === "sell" ? "sell" : "buy",
  })) as ProofFillRow[];

  const all = mergeProofFills(rows, SEEDS, 200) as Array<Record<string, unknown>>;
  const total = all.length;
  const merged = all.slice(0, Math.max(1, limit));
  const fills = merged.map((f) => {
    const sig = String(f.sig ?? "");
    const pool = String(f.pool ?? "");
    const known = { symbol: KNOWN_SYMBOLS[sig] ?? String(f.symbol ?? "") };
    const txUrl = typeof f.txUrl === "string" && /^https:\/\//.test(f.txUrl) ? f.txUrl : `${txBase}/${sig}`;
    return {
      sig,
      pool,
      symbol: cleanSymbol(String(f.symbol ?? ""), known),
      side: (f.side === "sell" ? "sell" : "buy") as "buy" | "sell",
      bps: Number(f.bps),
      grade: String(f.grade ?? ""),
      gradedAt: String(f.gradedAt ?? ""),
      gradeHref: `/audit?tab=fill&pool=${encodeURIComponent(pool)}&sig=${encodeURIComponent(sig)}`,
      txUrl,
      reference: referenceLabel(typeof f.referenceSource === "string" ? f.referenceSource : undefined),
    };
  });
  return { fills, total };
}

export interface StoredFillLookup {
  sig: string;
  pool: string;
  symbol: string;
  side: "buy" | "sell";
  bps: number;
  grade: string;
  gradedAt: string;
  paidPriceUsd: number | null;
  referencePriceUsd: number | null;
  referenceSource: string;
  peerTrades: number;
  volumeUsd: number | null;
}

export function findPersistedOrSeedFill(pool: string, sig: string): StoredFillLookup | null {
  try {
    const stored = listPersistedFills(200);
    const hit = stored.find((f) => f.sig === sig && (!pool || f.pool === pool));
    if (hit && hit.grade && hit.bps !== null && Number.isFinite(hit.bps)) {
      return {
        sig: hit.sig,
        pool: hit.pool,
        symbol: cleanSymbol(hit.symbol ?? "", { symbol: KNOWN_SYMBOLS[hit.sig] ?? "" }),
        side: hit.kind === "sell" ? "sell" : "buy",
        bps: hit.bps,
        grade: hit.grade,
        gradedAt: hit.gradedAt,
        paidPriceUsd: hit.paidPriceUsd ?? null,
        referencePriceUsd: hit.referencePriceUsd ?? null,
        referenceSource: hit.referenceSource || "previous_1s_candle",
        peerTrades: Number(hit.peerTrades ?? 0),
        volumeUsd: hit.volumeUsd ?? null,
      };
    }
  } catch {
    // Fall through to seeds
  }
  const seed = SEEDS.find((s) => s.sig === sig && (!pool || s.pool === pool));
  if (!seed) return null;
  return {
    sig: seed.sig,
    pool: seed.pool,
    symbol: seed.symbol,
    side: seed.side === "sell" ? "sell" : "buy",
    bps: seed.bps,
    grade: seed.grade,
    gradedAt: seed.gradedAt,
    paidPriceUsd: null,
    referencePriceUsd: null,
    referenceSource: seed.referenceSource,
    peerTrades: seed.referenceSource === "peer_trades_same_second" ? 1 : 0,
    volumeUsd: null,
  };
}
