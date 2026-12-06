// Pull a token cohort and every top trader, then store the raw matrix.
import fs from 'node:fs'
import path from 'node:path'

const env = Object.fromEntries(
  fs.readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split('\n').filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
)
const BASE = env.CG_BASE
const HEAD = { [env.CG_HEADER]: env.CG_API_KEY, accept: 'application/json' }
const OUT = path.join(process.cwd(), 'data')
fs.mkdirSync(OUT, { recursive: true })

let calls = 0
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// The pool feed is cheap and the trader feed is one call per token. Throttle so a bigger cohort
// does not trip a rate limit, and retry the two statuses that mean "later" rather than "no".
async function cg(p, attempt = 1) {
  calls++
  const r = await fetch(BASE + p, { headers: HEAD })
  const j = await r.json().catch(() => null)
  if ((r.status === 429 || r.status >= 500) && attempt <= 3) {
    await sleep(800 * attempt)
    return cg(p, attempt + 1)
  }
  await sleep(180)
  if (!r.ok) return { ok: false, status: r.status, err: j?.status?.error_message, body: j }
  return { ok: true, json: j }
}

// find the first array of objects that look like traders anywhere in the payload
function findTraders(node) {
  if (Array.isArray(node)) {
    if (node.length && typeof node[0] === 'object' && node[0] && ('address' in node[0] || 'wallet_address' in node[0])) return node
    for (const v of node) { const r = findTraders(v); if (r) return r }
    return null
  }
  if (node && typeof node === 'object') {
    for (const v of Object.values(node)) { const r = findTraders(v); if (r) return r }
  }
  return null
}

const [limitTokens, pages] = [Number(process.argv[2] || 5), Number(process.argv[3] || 1)]
const pools = []
for (let page = 1; page <= pages; page++) {
  const r = await cg(`/onchain/networks/solana/pools?page=${page}`)
  if (!r.ok) { console.error('pools failed', r.status, r.err); break }
  pools.push(...(r.json.data || []))
}
const seen = new Set()
const tokens = []
for (const p of pools) {
  const a = p.attributes || {}
  const tid = (p.relationships?.base_token?.data?.id || '').split('_').pop()
  if (!tid || seen.has(tid)) continue
  seen.add(tid)
  tokens.push({ token: tid, symbol: (a.name || '').split(' / ')[0], pool: a.address, created: a.pool_created_at })
  if (tokens.length >= limitTokens) break
}

const rows = []
const perToken = []
let done = 0
for (const t of tokens) {
  let r
  try {
    r = await cg(`/onchain/networks/solana/tokens/${t.token}/top_traders?sort=realized_pnl_usd_desc`)
  } catch (e) {
    r = { ok: false, status: 0 }
  }
  const traders = r.ok ? findTraders(r.json) : null
  done++
  if (done % 25 === 0) console.log('progress', done, '/', tokens.length, 'calls', calls, 'rows', rows.length)
  perToken.push({ ...t, status: r.status, traders: traders ? traders.length : 0 })
  for (const w of traders || []) {
    rows.push({
      token: t.token,
      symbol: t.symbol,
      address: w.address || w.wallet_address,
      realized: Number(w.realized_pnl_usd ?? 0),
      unrealized: Number(w.unrealized_pnl_usd ?? 0),
      buys: Number(w.total_buy_count ?? w.buy_count ?? 0),
      sells: Number(w.total_sell_count ?? w.sell_count ?? 0),
      balance: Number(w.token_balance ?? 0),
      avgBuy: Number(w.avg_buy_price_usd ?? 0),
      avgSell: Number(w.avg_sell_price_usd ?? 0),
    })
  }
}

// bot / infrastructure filter, thresholds from env with sane defaults
const PNL_CEIL = Number(env.BOT_PNL_CEILING_USD || 1_000_000)
const BAL_CEIL = Number(env.BOT_BALANCE_CEILING || 100_000_000)
const TRADE_CEIL = Number(env.BOT_TRADE_CEILING || 5000)
for (const r of rows) {
  r.bot = r.realized > PNL_CEIL || r.balance > BAL_CEIL || r.buys + r.sells > TRADE_CEIL
  r.win = r.realized > 0
}

const clean = rows.filter((r) => !r.bot)
const byWallet = new Map()
for (const r of clean) {
  const e = byWallet.get(r.address) || { address: r.address, wins: 0, tokens: new Set(), pnl: 0 }
  e.tokens.add(r.token)
  if (r.win) e.wins++
  e.pnl += r.realized
  byWallet.set(r.address, e)
}
const wallets = [...byWallet.values()].map((w) => ({ ...w, tokens: w.tokens.size, repeat: w.wins >= 2 }))
const winners = wallets.filter((w) => w.wins >= 1)

const withTraders = perToken.filter((t) => t.traders > 0)
console.log('tokens with trader data', withTraders.length, 'of', perToken.length)

const perTokenStats = withTraders.map((t) => {
  const rs = clean.filter((r) => r.token === t.token)
  const total = rs.reduce((s, r) => s + Math.max(0, r.realized), 0)
  const top1 = rs.slice().sort((a, b) => b.realized - a.realized)[0]?.realized || 0
  const top5 = rs.slice().sort((a, b) => b.realized - a.realized).slice(0, 5).reduce((s, r) => s + Math.max(0, r.realized), 0)
  return { ...t, winners: rs.filter((r) => r.win).length, tracked: rs.length, totalProfit: total, top1Share: total ? top1 / total : 0, top5Share: total ? top5 / total : 0 }
})

fs.writeFileSync(path.join(OUT, 'study.json'), JSON.stringify({ generated: new Date().toISOString(), calls, tokens: perTokenStats, rows, wallets, summary: {
  tokens: perTokenStats.length,
  rawTraders: rows.length,
  bots: rows.length - clean.length,
  wallets: wallets.length,
  winners: winners.length,
  repeatWinners: winners.filter((w) => w.repeat).length,
  oneHit: winners.filter((w) => w.wins === 1).length,
} }, null, 1))

const s = JSON.parse(fs.readFileSync(path.join(OUT, 'study.json'), 'utf8')).summary
console.log('requests', calls)
console.log('tokens', perTokenStats.map((t) => `${t.symbol}:${t.traders}`).join(' '))
console.log('summary', JSON.stringify(s))
console.log('repeat rate', winners.length ? (s.repeatWinners / winners.length).toFixed(3) : 'n/a')
for (const t of perTokenStats) console.log(` ${t.symbol.padEnd(10)} top1 ${(t.top1Share * 100).toFixed(0)}% top5 ${(t.top5Share * 100).toFixed(0)}%`)
