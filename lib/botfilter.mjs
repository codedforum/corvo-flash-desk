// Shared bot and infrastructure filter. A wallet is flagged, never silently dropped.
export const DEFAULTS = { pnlCeiling: 1_000_000, balanceCeiling: 100_000_000, tradeCeiling: 5000 }

export function classify(row, limits = DEFAULTS) {
  const reasons = []
  if (Number(row.realized) > limits.pnlCeiling) reasons.push('realized_ceiling')
  if (Number(row.balance) > limits.balanceCeiling) reasons.push('balance_ceiling')
  if (Number(row.buys) + Number(row.sells) > limits.tradeCeiling) reasons.push('trade_ceiling')
  return { bot: reasons.length > 0, reasons }
}
