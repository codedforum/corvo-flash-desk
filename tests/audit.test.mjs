import test from 'node:test';
import assert from 'node:assert/strict';
import {
  costOf,
  letterForBps,
  sizeBucket,
  routeLabel,
  driftPct,
  summarize,
  adviceFor,
  ROUTE_PROGRAMS,
  SOL_MINT,
} from '../lib/audit.mjs';

const fill = (over = {}) => ({
  sig: 'sig',
  symbol: 'BLZE',
  paidUsd: 100,
  receivedUsd: 99,
  costUsd: 1,
  bps: 100,
  grade: 'C',
  route: 'Jupiter via Raydium AMM',
  feeUsd: 0.01,
  priorityFeeUsd: 0.005,
  drift5mPct: 0.5,
  drift1hPct: null,
  drift24hPct: null,
  ...over,
});

test('a buy that pays above market is a positive cost', () => {
  const r = costOf(100, 99);
  assert.equal(r.costUsd, 1);
  assert.equal(Math.round(r.bps), 100);
});

test('a sell that receives below market is the same positive cost', () => {
  const r = costOf(100, 98.5);
  assert.equal(r.costUsd, 1.5);
  assert.equal(Math.round(r.bps), 150);
});

test('a fill better than market is a negative cost', () => {
  const r = costOf(100, 100.5);
  assert.ok(r.bps < 0);
});

test('missing or zero paid value has no cost, never Infinity', () => {
  assert.equal(costOf(0, 10), null);
  assert.equal(costOf(null, 10), null);
  assert.equal(costOf(100, null), null);
});

test('letters follow the published thresholds and never drift from the grader', () => {
  assert.equal(letterForBps(0), 'A');
  assert.equal(letterForBps(25), 'A');
  assert.equal(letterForBps(26), 'B');
  assert.equal(letterForBps(75), 'B');
  assert.equal(letterForBps(76), 'C');
  assert.equal(letterForBps(150), 'C');
  assert.equal(letterForBps(151), 'D');
  assert.equal(letterForBps(null), null);
});

test('size buckets cover the boundaries', () => {
  assert.equal(sizeBucket(0), 'micro');
  assert.equal(sizeBucket(50), 'micro');
  assert.equal(sizeBucket(50.01), 'small');
  assert.equal(sizeBucket(250), 'small');
  assert.equal(sizeBucket(1000), 'mid');
  assert.equal(sizeBucket(1000.01), 'large');
  assert.equal(sizeBucket(null), 'micro');
});

test('route reads the router and the venue, not a raw program id', () => {
  const jup = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
  const ray = '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8';
  assert.equal(routeLabel([jup, ray]), 'Jupiter via Raydium AMM');
  assert.equal(routeLabel([jup]), 'Jupiter');
  assert.equal(routeLabel([ray]), 'Raydium AMM');
  assert.equal(routeLabel([]), 'Direct or other');
  assert.equal(routeLabel(['unknown']), 'Direct or other');
  assert.ok(ROUTE_PROGRAMS[jup]);
});

test('SOL mint is the wrapped one the transaction reports', () => {
  assert.equal(SOL_MINT, 'So11111111111111111111111111111111111111112');
});

test('drift is the unsigned move after the fill', () => {
  assert.ok(Math.abs(driftPct(1, 1.1) - 10) < 1e-9);
  assert.ok(Math.abs(driftPct(1, 0.9) + 10) < 1e-9);
  assert.equal(driftPct(0, 1), null);
});

test('summary totals, median, worst and buckets come from the rows, not from a formula of convenience', () => {
  const rows = [
    fill({ sig: 'a', paidUsd: 100, costUsd: 2, bps: 200, grade: 'D' }),
    fill({ sig: 'b', paidUsd: 100, costUsd: 0.4, bps: 40, grade: 'B' }),
    fill({ sig: 'c', paidUsd: 1000, costUsd: 5, bps: 50, grade: 'B' }),
  ];
  const s = summarize(rows);
  assert.equal(s.fills, 3);
  assert.equal(s.pricedFills, 3);
  assert.equal(s.paidUsd, 1200);
  assert.equal(Math.round(s.costUsd), 7);
  // 2 + 0.4 + 5 = 7.4 against 1,200 spent is 61.7 bps
  assert.equal(Math.round(s.bps), 62);
  assert.equal(s.medianBps, 50);
  assert.equal(s.worst.sig, 'a');
  assert.equal(s.grades.D, 1);
  assert.equal(s.grades.B, 2);
  const small = s.byBucket.find((b) => b.id === 'small');
  assert.equal(small.count, 2, 'the two $100 fills belong to the $50 to $250 bucket');
  assert.equal(Math.round(small.bps), 120);
  assert.equal(s.byRoute[0].route, 'Jupiter via Raydium AMM');
});

test('a fill with no price is counted but not priced, so it cannot skew the bps', () => {
  const s = summarize([fill(), fill({ sig: 'x', paidUsd: null, bps: null, costUsd: null })]);
  assert.equal(s.fills, 2);
  assert.equal(s.pricedFills, 1);
  assert.equal(Math.round(s.bps), 100);
});

test('advice names the worst fill against the median and stays actionable', () => {
  const rows = [
    fill({ sig: 'a', symbol: 'BLZE', bps: 300, costUsd: 3, paidUsd: 100, grade: 'D' }),
    fill({ sig: 'b', bps: 20, costUsd: 0.2, paidUsd: 100, grade: 'A' }),
    fill({ sig: 'c', bps: 25, costUsd: 0.25, paidUsd: 100, grade: 'A' }),
  ];
  const out = adviceFor(summarize(rows), rows);
  assert.ok(out.length >= 1);
  assert.match(out.join(' '), /BLZE/);
});

test('advice never invents a sentence when there is nothing to price', () => {
  const out = adviceFor(summarize([]), []);
  assert.equal(out.length, 1);
  assert.match(out[0], /No priced swaps/);
});

test('fee share is reported against spend, not against cost', () => {
  const s = summarize([fill({ paidUsd: 1000, feeUsd: 5, priorityFeeUsd: 2, costUsd: 1, bps: 10 })]);
  assert.equal(Number(s.feeSharePct.toFixed(2)), 0.5);
  assert.equal(s.feesUsd, 5);
  assert.equal(s.priorityUsd, 2);
});
