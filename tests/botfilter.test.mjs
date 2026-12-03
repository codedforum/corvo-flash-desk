import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classify, DEFAULTS } from '../lib/botfilter.mjs'

test('the $146M aggregator is flagged on realized pnl', () => {
  const r = classify({ realized: 146_000_000, balance: 300_000, buys: 40, sells: 38 })
  assert.equal(r.bot, true)
  assert.deepEqual(r.reasons, ['realized_ceiling'])
})

test('a normal winner passes', () => {
  assert.equal(classify({ realized: 4200, balance: 12000, buys: 6, sells: 4 }).bot, false)
})

test('balance and trade ceilings both fire', () => {
  const r = classify({ realized: 10, balance: DEFAULTS.balanceCeiling + 1, buys: 9000, sells: 10 })
  assert.deepEqual(r.reasons, ['balance_ceiling', 'trade_ceiling'])
})
