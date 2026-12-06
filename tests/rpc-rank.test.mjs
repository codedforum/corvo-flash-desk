import test from 'node:test';
import assert from 'node:assert/strict';
import { hostOf, rankEndpoints, recordSuccess, recordFailure } from '../lib/rpc-rank.mjs';

const E = (url, label) => ({ url, label });

test('hostOf reads the host and never throws on rubbish', () => {
  assert.equal(hostOf('https://solana-rpc.publicnode.com'), 'solana-rpc.publicnode.com');
  assert.equal(hostOf('not a url'), 'not a url');
});

test('a measured fast endpoint outranks a measured slow one', () => {
  const state = { slow: { ewma: 400 }, fast: { ewma: 40 } };
  const out = rankEndpoints([E('slow'), E('fast')], state);
  assert.deepEqual(out.map((e) => e.url), ['fast', 'slow']);
});

test('an unknown endpoint sits between them, so it gets discovered', () => {
  const state = { slow: { ewma: 400 }, fast: { ewma: 40 } };
  const out = rankEndpoints([E('slow'), E('fast'), E('new')], state);
  assert.deepEqual(out.map((e) => e.url), ['fast', 'new', 'slow']);
});

test('ties keep the configured order', () => {
  const out = rankEndpoints([E('a'), E('b'), E('c')], {});
  assert.deepEqual(out.map((e) => e.url), ['a', 'b', 'c']);
});

test('a cooling endpoint moves to the back, soonest recovery first', () => {
  const now = 1_000_000;
  const state = { a: { ewma: 10, downUntil: now + 30_000 }, b: { ewma: 10 }, c: { ewma: 10, downUntil: now + 5_000 } };
  const out = rankEndpoints([E('a'), E('b'), E('c')], state, now);
  assert.deepEqual(out.map((e) => e.url), ['b', 'c', 'a']);
  assert.equal(out[1].down, true);
  assert.equal(out[1].downFor, 5_000);
});

test('a cooled endpoint is healthy again after its window', () => {
  const now = 1_000_000;
  const state = { a: { ewma: 10, downUntil: now - 1 } };
  const out = rankEndpoints([E('a'), E('b')], state, now);
  assert.equal(out[0].url, 'a');
  assert.equal(out[0].down, false);
});

test('success blends the new latency and clears the cooldown', () => {
  const state = { a: { ewma: 100, fails: 3, downUntil: Date.now() + 60_000 } };
  recordSuccess(state, 'a', 20);
  assert.equal(state.a.fails, 0);
  assert.equal(state.a.downUntil, 0);
  assert.ok(state.a.ewma < 100 && state.a.ewma > 20, 'blended, not replaced');
});

test('a rate limit parks the node longer than a hard error', () => {
  const now = 1_000_000;
  const a = {};
  recordFailure(a, 'x', 429, now);
  const b = {};
  recordFailure(b, 'x', 500, now);
  const c = {};
  recordFailure(c, 'x', 0, now);
  assert.ok(a.x.downUntil - now >= 45_000);
  assert.ok(b.x.downUntil - now >= 15_000);
  assert.ok(c.x.downUntil - now >= 20_000);
  assert.ok(a.x.downUntil > b.x.downUntil, '429 cools longer than 500');
});

test('failures accumulate so the health report can show them', () => {
  const state = {};
  recordFailure(state, 'x', 502);
  recordFailure(state, 'x', 502);
  assert.equal(state.x.fails, 2);
});
