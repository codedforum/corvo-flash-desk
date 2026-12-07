export interface ProofFillRow {
  sig: string;
  pool?: string;
  symbol?: string;
  side?: string;
  bps: number;
  grade: string;
  gradedAt?: string;
  referenceSource?: string;
  txUrl?: string;
  [key: string]: unknown;
}

export function cleanSymbol(symbol: unknown, known?: { symbol?: string }): string;
export function mergeProofFills(stored?: ProofFillRow[], seeds?: ProofFillRow[], limit?: number): ProofFillRow[];
export function bpsLabel(bps: unknown): string;
export function bpsPhrase(bps: unknown): string;
