export interface GradeFillResult {
  ok: boolean;
  reason?: string;
  reference?: number;
  peerTrades?: number;
  bps?: number;
  grade?: "A" | "B" | "C" | "D";
  side?: "buy" | "sell";
  source?: "peer_trades_same_second" | "previous_1s_candle";
}

export function gradeFill(input: {
  paidPriceUsd: number;
  side?: "buy" | "sell";
  sameSecond?: Array<{ price: number }>;
  previousCandle?: { close: number } | null;
}): GradeFillResult;
