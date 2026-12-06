export interface AuditFillLike {
  sig: string;
  symbol: string;
  paidUsd: number | null;
  costUsd: number | null;
  bps: number | null;
  grade: 'A' | 'B' | 'C' | 'D' | null;
  route: string;
  feeUsd?: number | null;
  drift5mPct?: number | null;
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

export interface AuditSummaryShape {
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
  best: AuditFillLike | null;
  grades: { A: number; B: number; C: number; D: number };
  byRoute: AuditRouteRow[];
  byBucket: AuditBucketRow[];
  drift: { m5: number | null; h1: number | null; h24: number | null };
}

export const ROUTE_PROGRAMS: Record<string, string>;
export const STABLE_MINTS: Set<string>;
export const SOL_MINT: string;
export const SIZE_BUCKETS: Array<{ id: string; label: string; max: number }>;

export function routeLabel(programIds?: string[]): string;
export function sizeBucket(usd: unknown): string;
export function costOf(paidUsd: unknown, receivedUsd: unknown): { costUsd: number; bps: number } | null;
export function letterForBps(bps: unknown): 'A' | 'B' | 'C' | 'D' | null;
export function driftPct(fillPriceUsd: unknown, laterPriceUsd: unknown): number | null;
export function summarize(fills?: AuditFillLike[]): AuditSummaryShape;
export function adviceFor(summary: AuditSummaryShape, fills?: AuditFillLike[]): string[];
