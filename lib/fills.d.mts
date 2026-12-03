export function findTrade(
  trades: Array<Record<string, unknown>>,
  signature: string
): Record<string, unknown> | null;

export function tradesInSecond(
  trades: Array<Record<string, unknown>>,
  ts: number,
  excludeSig?: string
): Array<{ price: number }>;
