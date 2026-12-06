import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSymbol, mergeProofFills, bpsLabel } from '../lib/proof-fills.mjs';

const row = (over = {}) => ({
  sig: 'sig-1',
  pool: 'pool-1',
  symbol: 'PENGU',
  side: 'sell',
  bps: 60,
  grade: 'B',
  gradedAt: '2026-12-03T18:00:00.000Z',
  ...over,
});

test('a sell labelled with its quote asset is not shown as the token', () => {
  assert.equal(cleanSymbol('SOL-POOL', { symbol: 'PENGU' }), 'PENGU');
  assert.equal(cleanSymbol('SOL', { symbol: 'BLZE' }), 'BLZE');
  assert.equal(cleanSymbol('USDC', { symbol: 'WIF' }), 'WIF');
  assert.equal(cleanSymbol('', { symbol: 'BONK' }), 'BONK');
  assert.equal(cleanSymbol('PENGU', { symbol: 'PENGU' }), 'PENGU');
  assert.equal(cleanSymbol(null, {}), 'TOKEN');
  assert.equal(cleanSymbol('SOL-POOL', { symbol: 'SOL-POOL' }), 'TOKEN', 'a quote-like known name cannot survive');
});

test('the same signature is only listed once, and the newest record wins', () => {
  const older = row({ sig: 'a', bps: 90, gradedAt: '2026-12-03T10:00:00.000Z' });
  const newer = row({ sig: 'a', bps: 60, gradedAt: '2026-12-03T18:00:00.000Z' });
  const out = mergeProofFills([older], [newer], 6);
  assert.equal(out.length, 1);
  assert.equal(out[0].bps, 60);
});

test('newest fills come first so the strip grows at the front', () => {
  const out = mergeProofFills(
    [
      row({ sig: 'old', gradedAt: '2026-12-01T00:00:00.000Z' }),
      row({ sig: 'new', gradedAt: '2026-12-04T00:00:00.000Z' }),
      row({ sig: 'mid', gradedAt: '2026-12-03T00:00:00.000Z' }),
    ],
    [],
    6
  );
  assert.deepEqual(out.map((r) => r.sig), ['new', 'mid', 'old']);
});

test('fills with no bps or no grade are not proof and are dropped', () => {
  const out = mergeProofFills(
    [row({ sig: 'ok' }), row({ sig: 'no-bps', bps: null }), row({ sig: 'no-grade', grade: '' })],
    [],
    6
  );
  assert.deepEqual(out.map((r) => r.sig), ['ok']);
});

test('the limit is respected', () => {
  const rows = Array.from({ length: 10 }, (_, i) => row({ sig: `s${i}`, gradedAt: `2026-12-0${(i % 9) + 1}T00:00:00.000Z` }));
  assert.equal(mergeProofFills(rows, [], 3).length, 3);
});

test('seeds fill an empty store, so the strip is never blank on a fresh deploy', () => {
  const seed = row({ sig: 'seed-1', symbol: 'BLZE', bps: 60, grade: 'B' });
  const out = mergeProofFills([], [seed], 6);
  assert.equal(out.length, 1);
  assert.equal(out[0].symbol, 'BLZE');
});

test('a stored fill beats the seed for the same signature', () => {
  const seed = row({ sig: 'same', bps: 999, gradedAt: '2026-12-01T00:00:00.000Z' });
  const stored = row({ sig: 'same', bps: 60, gradedAt: '2026-12-03T18:00:00.000Z' });
  const out = mergeProofFills([stored], [seed], 6);
  assert.equal(out[0].bps, 60);
});

test('bps reads with a sign only when it is a real gain side', () => {
  assert.equal(bpsLabel(60), '+60 bps');
  assert.equal(bpsLabel(-16), '-16 bps');
  assert.equal(bpsLabel(0), '0 bps');
  assert.equal(bpsLabel(null), 'n/a');
});
