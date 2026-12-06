// Pure helpers for the wallet fill audit. No network here, so the arithmetic a judge checks is
// testable on its own: what a swap cost against the market at the moment it landed.
//
// The rule is the same one the single-fill grader uses. Both legs are valued at the market price for
// the minute the swap landed in, so the difference is what the trade gave up: price impact, pool fee,
// and any router take. Network fees are counted separately because they are not a market cost.

export const ROUTE_PROGRAMS = {
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: 'Jupiter',
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': 'Raydium AMM',
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: 'Raydium CLMM',
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: 'Orca',
  '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P': 'Pump.fun',
  pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA: 'PumpSwap',
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: 'Meteora DLMM',
  Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB: 'Meteora DAMM',
  PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY: 'Phoenix',
  opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb: 'OpenBook',
  '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM': 'Raydium CPMM',
};

export const STABLE_MINTS = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);

export const SOL_MINT = 'So11111111111111111111111111111111111111112';

export const SIZE_BUCKETS = [
  { id: 'micro', label: 'Up to $50', max: 50 },
  { id: 'small', label: '$50 to $250', max: 250 },
  { id: 'mid', label: '$250 to $1,000', max: 1000 },
  { id: 'large', label: 'Over $1,000', max: Infinity },
];

export function routeLabel(programIds = []) {
  const seen = [];
  for (const id of programIds) {
    const label = ROUTE_PROGRAMS[id];
    if (label && !seen.includes(label)) seen.push(label);
  }
  if (!seen.length) return 'Direct or other';
  const venue = seen.find((s) => s !== 'Jupiter');
  if (seen.includes('Jupiter')) return venue ? 'Jupiter via ' + venue : 'Jupiter';
  return seen.slice(0, 2).join(' and ');
}

export function sizeBucket(usd) {
  const n = Number(usd);
  if (!Number.isFinite(n) || n <= 0) return SIZE_BUCKETS[0].id;
  return (SIZE_BUCKETS.find((b) => n <= b.max) || SIZE_BUCKETS[SIZE_BUCKETS.length - 1]).id;
}

// A buy that lands above market and a sell that lands below it both cost the trader, so cost is
// always paid minus received with both legs valued at market. Positive means money given up.
export function costOf(paidUsd, receivedUsd) {
  // Number(null) is 0, and a missing leg must never read as a free trade.
  if (paidUsd === null || paidUsd === undefined || receivedUsd === null || receivedUsd === undefined) return null;
  const paid = Number(paidUsd);
  const got = Number(receivedUsd);
  if (!Number.isFinite(paid) || !Number.isFinite(got) || paid <= 0) return null;
  const costUsd = paid - got;
  return { costUsd, bps: (costUsd / paid) * 10_000 };
}

// Same thresholds as the single fill grade, so a wallet audit and a fill grade never disagree.
export function letterForBps(bps) {
  if (bps === null || bps === undefined || !Number.isFinite(Number(bps))) return null;
  const n = Number(bps);
  if (n <= 25) return 'A';
  if (n <= 75) return 'B';
  if (n <= 150) return 'C';
  return 'D';
}

// What the price did next, unsigned, so a bad entry can be told apart from bad luck.
export function driftPct(fillPriceUsd, laterPriceUsd) {
  const a = Number(fillPriceUsd);
  const b = Number(laterPriceUsd);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return null;
  return ((b - a) / a) * 100;
}

function median(values) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export function summarize(fills = []) {
  const priced = fills.filter((f) => Number.isFinite(f.paidUsd) && Number.isFinite(f.bps));
  const paidUsd = priced.reduce((s, f) => s + f.paidUsd, 0);
  const costUsd = priced.reduce((s, f) => s + (f.costUsd || 0), 0);
  const feesUsd = fills.reduce((s, f) => s + (Number(f.feeUsd) || 0), 0);
  const priorityUsd = fills.reduce((s, f) => s + (Number(f.priorityFeeUsd) || 0), 0);
  const bpsValues = priced.map((f) => f.bps);
  const worst = priced.reduce((w, f) => (w === null || f.bps > w.bps ? f : w), null);

  const byRouteMap = new Map();
  for (const f of priced) {
    const row = byRouteMap.get(f.route) || { route: f.route, count: 0, paidUsd: 0, costUsd: 0 };
    row.count += 1;
    row.paidUsd += f.paidUsd;
    row.costUsd += f.costUsd || 0;
    byRouteMap.set(f.route, row);
  }
  const byRoute = [...byRouteMap.values()]
    .map((r) => ({ ...r, bps: r.paidUsd > 0 ? (r.costUsd / r.paidUsd) * 10_000 : null }))
    .sort((a, b) => (b.bps ?? -Infinity) - (a.bps ?? -Infinity));

  const byBucket = SIZE_BUCKETS.map((b) => {
    const rows = priced.filter((f) => sizeBucket(f.paidUsd) === b.id);
    const paid = rows.reduce((s, f) => s + f.paidUsd, 0);
    const cost = rows.reduce((s, f) => s + (f.costUsd || 0), 0);
    return {
      id: b.id,
      label: b.label,
      count: rows.length,
      paidUsd: paid,
      costUsd: cost,
      bps: paid > 0 ? (cost / paid) * 10_000 : null,
    };
  });

  const grades = { A: 0, B: 0, C: 0, D: 0 };
  for (const f of priced) if (f.grade && grades[f.grade] !== undefined) grades[f.grade] += 1;

  const avg = (key) => {
    const vals = fills.map((f) => f[key]).filter((v) => Number.isFinite(v));
    return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  };

  return {
    fills: fills.length,
    pricedFills: priced.length,
    paidUsd,
    costUsd,
    bps: paidUsd > 0 ? (costUsd / paidUsd) * 10_000 : null,
    medianBps: median(bpsValues),
    feesUsd,
    priorityUsd,
    feeSharePct: paidUsd > 0 ? (feesUsd / paidUsd) * 100 : null,
    worst: worst ? { sig: worst.sig, symbol: worst.symbol, bps: worst.bps, costUsd: worst.costUsd } : null,
    best: priced.length ? priced.reduce((b, f) => (b === null || f.bps < b.bps ? f : b)) : null,
    grades,
    byRoute,
    byBucket,
    drift: { m5: avg('drift5mPct'), h1: avg('drift1hPct'), h24: avg('drift24hPct') },
  };
}

// Three sentences a trader can act on, derived from the numbers above, never invented.
export function adviceFor(summary, fills = []) {
  const out = [];
  if (!summary || !summary.pricedFills) {
    return ['No priced swaps in this window. Try a wallet with recent Solana swaps, or raise the limit.'];
  }

  const median = summary.medianBps;
  if (summary.worst && Number.isFinite(summary.worst.bps) && Number.isFinite(median) && summary.worst.bps > median + 40) {
    const typical = median < 0
      ? `a typical ${Math.round(median)} bps, which is better than market`
      : `a typical ${Math.round(median)} bps`;
    out.push(`Your worst fill, ${summary.worst.symbol}, gave up ${Math.round(summary.worst.bps)} bps against ${typical}.`);
  }

  const expensiveRoute = summary.byRoute.find((r) => Number.isFinite(r.bps) && Number.isFinite(median) && r.bps > median + 30 && r.count >= 2);
  if (expensiveRoute) {
    out.push(`${expensiveRoute.route} cost you ${Math.round(expensiveRoute.bps)} bps across ${expensiveRoute.count} fills, above your average.`);
  }

  const micro = summary.byBucket.find((b) => b.id === 'micro');
  const mid = summary.byBucket.find((b) => b.id === 'mid');
  if (micro && mid && Number.isFinite(micro.bps) && Number.isFinite(mid.bps) && micro.bps > mid.bps + 30 && micro.count >= 2) {
    out.push(`Fills under $50 cost ${Math.round(micro.bps)} bps against ${Math.round(mid.bps)} bps at $250 to $1,000, so batching helps.`);
  }

  if (Number.isFinite(summary.feeSharePct) && summary.feeSharePct > 0.2) {
    out.push(`Network and priority fees were ${summary.feeSharePct.toFixed(2)}% of what you spent, which is high for these sizes.`);
  }

  const bigDrift = fills.find((f) => Number.isFinite(f.drift5mPct) && Math.abs(f.drift5mPct) > 3);
  if (bigDrift) {
    out.push(`${bigDrift.symbol} moved ${bigDrift.drift5mPct.toFixed(1)}% in the five minutes after your fill, so entry timing mattered there.`);
  }

  if (!out.length) out.push('Every fill landed within a normal cost range for its size. Nothing here needs fixing.');
  return out.slice(0, 3);
}
