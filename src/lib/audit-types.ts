export type AuditSide = "buy" | "sell" | "swap";

export interface AuditFill {
  sig: string;
  ts: string;
  side: AuditSide;
  symbol: string;
  mint: string;
  tokenAmount: number;
  counterMint: string;
  counterSymbol: string;
  counterAmount: number;
  paidUsd: number | null;
  receivedUsd: number | null;
  costUsd: number | null;
  bps: number | null;
  grade: "A" | "B" | "C" | "D" | null;
  route: string;
  feeUsd: number | null;
  priorityFeeUsd: number | null;
  priceUsd: number | null;
  counterPriceUsd: number | null;
  priceCandleTs: string | null;
  dust: boolean;
  drift5mPct: number | null;
  drift1hPct: number | null;
  drift24hPct: number | null;
  txUrl: string;
}

export interface AuditRouteRow {
  route: string;
  count: number;
  paidUsd: number;
  costUsd: number;
  bps: number | null;
}

export interface AuditBucketRow {
  id: string;
  label: string;
  count: number;
  paidUsd: number;
  costUsd: number;
  bps: number | null;
}

export interface AuditSummary {
  fills: number;
  pricedFills: number;
  paidUsd: number;
  costUsd: number;
  bps: number | null;
  medianBps: number | null;
  feesUsd: number;
  priorityUsd: number;
  feeSharePct: number | null;
  worst: { sig: string; symbol: string; bps: number; costUsd: number | null } | null;
  best: { sig: string; symbol: string; bps: number } | null;
  grades: { A: number; B: number; C: number; D: number };
  byRoute: AuditRouteRow[];
  byBucket: AuditBucketRow[];
  drift: { m5: number | null; h1: number | null; h24: number | null };
}

export interface AuditSource {
  label: string;
  endpoint: string;
  status: number;
}

export interface WalletAuditResult {
  wallet: string;
  fetchedAt: string;
  window: { from: string | null; to: string | null; signatures: number };
  fills: AuditFill[];
  summary: AuditSummary;
  advice: string[];
  notes: string[];
  sources: AuditSource[];
}
