// Pre-trade gate. Rules are published, not scored: each one passes or fails on a raw CoinGecko value.
export const RULES = {
  mintRevoked: true,
  freezeRevoked: true,
  maxTop10Pct: 60,
  maxDevPct: 10,
  minPoolAgeMinutes: 30,
  minLiquidityUsd: 15000,
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v))

export function evaluate({ info = {}, pool = {}, sizeUsd = 0 }, rules = RULES) {
  const checks = []
  const add = (id, label, pass, value, limit, raw) => checks.push({ id, label, pass, value, limit, raw })

  const mint = info.mint_authority
  add('mint_authority', 'Creator cannot mint more supply', mint === 'no', mint, 'no', mint)
  const freeze = info.freeze_authority
  add('freeze_authority', 'Creator cannot freeze wallets', freeze === 'no', freeze, 'no', freeze)

  const top10 = num(info?.holders?.distribution_percentage?.top_10)
  add('top10', 'Top 10 holders under limit', top10 !== null && top10 <= rules.maxTop10Pct, top10, rules.maxTop10Pct, info?.holders?.distribution_percentage?.top_10)

  const dev = num(info.developer_holding_percentage)
  add('dev_holding', 'Developer holding under limit', dev !== null && dev <= rules.maxDevPct, dev, rules.maxDevPct, info.developer_holding_percentage)

  const created = pool.pool_created_at ? Date.parse(pool.pool_created_at) : null
  const ageMin = created ? (Date.now() - created) / 60000 : null
  add('pool_age', 'Pool old enough', ageMin !== null && ageMin >= rules.minPoolAgeMinutes, ageMin === null ? null : Math.round(ageMin), rules.minPoolAgeMinutes, pool.pool_created_at)

  const liq = num(pool.reserve_in_usd)
  add('liquidity', 'Pool liquidity over floor', liq !== null && liq >= rules.minLiquidityUsd, liq, rules.minLiquidityUsd, pool.reserve_in_usd)

  const depth = num(pool.reserve_in_usd)
  const hasValidSize = Number.isFinite(sizeUsd) && sizeUsd > 0
  const hasValidDepth = depth !== null && Number.isFinite(depth) && depth > 0
  const sizeOk = hasValidSize && hasValidDepth ? sizeUsd <= depth * 0.02 : false
  add('size_vs_depth', 'Order size (> $0) under 2% of pool depth', sizeOk, hasValidSize ? sizeUsd : 0, hasValidDepth ? Math.round(depth * 0.02) : null, pool.reserve_in_usd)

  const honey = info.is_honeypot
  if (honey !== undefined && honey !== null && String(honey).toLowerCase() !== 'unknown') {
    add('honeypot', 'Not flagged as a honeypot', honey === false || honey === 'no', honey, false, honey)
  }

  const failed = checks.filter((c) => c.pass === false)
  return { pass: failed.length === 0, checks, failed: failed.map((c) => c.id) }
}
