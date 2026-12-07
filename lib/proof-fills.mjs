// Pure merge for the home page proof strip. Stored fills come from the grader, seeds are the two
// mainnet fills named in the README, and the strip shows whichever is newest. No network here.

const QUOTE_LABEL = /^(sol|wsol|usdc|usdt)([-_ ]?pool)?$/i;

// A sell used to be labelled with its quote asset, so old records can read "SOL-POOL" or "SOL".
export function cleanSymbol(symbol, known = {}) {
  const s = typeof symbol === "string" ? symbol.trim() : "";
  if (s && !QUOTE_LABEL.test(s)) return s;
  // Fall back to the known name, but only if it is a real token name. A known value of "SOL-POOL"
  // came from the same bug and must not survive either.
  const k = typeof known.symbol === "string" ? known.symbol.trim() : "";
  if (k && !QUOTE_LABEL.test(k)) return k;
  return "TOKEN";
}

export function mergeProofFills(stored = [], seeds = [], limit = 6) {
  const bySig = new Map();
  for (const row of [...stored, ...seeds]) {
    if (!row || typeof row.sig !== "string" || !row.sig) continue;
    if (row.bps === null || row.bps === undefined || row.bps === "") continue;
    if (!Number.isFinite(Number(row.bps))) continue;
    if (!row.grade) continue;
    const at = Date.parse(row.gradedAt || 0) || 0;
    const prev = bySig.get(row.sig);
    const prevAt = prev ? Date.parse(prev.gradedAt || 0) || 0 : -1;
    if (!prev || at >= prevAt) bySig.set(row.sig, { ...row, gradedAt: row.gradedAt, _at: at });
  }
  return [...bySig.values()]
    .sort((a, b) => b._at - a._at)
    .slice(0, Math.max(1, limit))
    .map(({ _at, ...row }) => row);
}

// The strip is read at a glance by people who do not think in basis points.
// "9 bps better than market" cannot be misread for a loss the way "-9 bps" can.
export function bpsPhrase(bps) {
  if (bps === null || bps === undefined || bps === "") return "unmeasured";
  const n = Math.round(Number(bps));
  if (!Number.isFinite(n)) return "unmeasured";
  if (n === 0) return "at market";
  return n > 0 ? `${n} bps worse than market` : `${-n} bps better than market`;
}

export function bpsLabel(bps) {
  // Number(null) is 0, and a missing bps must read as missing, not as a perfect fill.
  if (bps === null || bps === undefined || bps === "") return "n/a";
  const n = Math.round(Number(bps));
  if (!Number.isFinite(n)) return "n/a";
  return `${n > 0 ? "+" : ""}${n} bps`;
}
