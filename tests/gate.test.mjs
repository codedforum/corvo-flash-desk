import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluate } from '../lib/gate.mjs'
import { gradeFill } from '../lib/grade.mjs'

const info = { mint_authority: 'no', freeze_authority: 'no', holders: { distribution_percentage: { top_10: '20' } }, developer_holding_percentage: 1, is_honeypot: 'unknown' }
const pool = { reserve_in_usd: 100000, pool_created_at: new Date(Date.now() - 3600e3).toISOString() }

test('clean token passes', () => assert.equal(evaluate({ info, pool, sizeUsd: 500 }).pass, true))
test('live mint fails the gate', () => {
  const r = evaluate({ info: { ...info, mint_authority: 'yes' }, pool })
  assert.equal(r.pass, false); assert.ok(r.failed.includes('mint_authority'))
})
test('concentrated top 10 fails', () => {
  const r = evaluate({ info: { ...info, holders: { distribution_percentage: { top_10: '99.8' } } }, pool })
  assert.equal(r.pass, false); assert.ok(r.failed.includes('top10'))
})
test('unknown honeypot does not fail the gate', () => assert.equal(evaluate({ info, pool, sizeUsd: 500 }).pass, true))
test('zero or missing order size fails depth rule', () => {
  const r0 = evaluate({ info, pool, sizeUsd: 0 })
  assert.equal(r0.pass, false); assert.ok(r0.failed.includes('size_vs_depth'))
  const rMissing = evaluate({ info, pool })
  assert.equal(rMissing.pass, false); assert.ok(rMissing.failed.includes('size_vs_depth'))
})
test('zero pool liquidity fails both liquidity and depth rules', () => {
  const r = evaluate({ info, pool: { ...pool, reserve_in_usd: 0 }, sizeUsd: 100 })
  assert.equal(r.pass, false)
  assert.ok(r.failed.includes('liquidity'))
  assert.ok(r.failed.includes('size_vs_depth'))
})
test('grading uses peer trades in the same second', () => {
  const g = gradeFill({ paidPriceUsd: 1.002, sameSecond: [{ price: 1 }, { price: 1.004 }] })
  assert.equal(g.source, 'peer_trades_same_second'); assert.equal(g.grade, 'A')
})
test('grading falls back to the previous candle and grades a bad fill D', () => {
  const g = gradeFill({ paidPriceUsd: 1.034, previousCandle: { close: 1 } })
  assert.equal(g.bps, 340); assert.equal(g.grade, 'D')
})

test('a sell below the reference is a cost, not a gain', () => {
  const g = gradeFill({ paidPriceUsd: 0.994, side: 'sell', previousCandle: { close: 1 } })
  assert.equal(g.bps, 60); assert.equal(g.grade, 'B'); assert.equal(g.side, 'sell')
})

test('a sell above the reference grades A with negative cost', () => {
  const g = gradeFill({ paidPriceUsd: 1.0016, side: 'sell', previousCandle: { close: 1 } })
  assert.equal(g.bps, -16); assert.equal(g.grade, 'A')
})

test('a buy above the reference is a cost', () => {
  const g = gradeFill({ paidPriceUsd: 1.006, side: 'buy', previousCandle: { close: 1 } })
  assert.equal(g.bps, 60); assert.equal(g.grade, 'B')
})
