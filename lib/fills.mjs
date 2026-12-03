// Resolve a signature to a graded fill using the pool trade feed.
export function findTrade(trades, signature) {
  const t = trades.find((x) => (x.tx_hash || x.signature || x.tx_from_address) === signature || (x.attributes || {}).tx_hash === signature)
  return t ? (t.attributes || t) : null
}
export function tradesInSecond(trades, ts, excludeSig) {
  return trades.filter((x) => {
    const a = x.attributes || x
    const t = Date.parse(a.block_timestamp || a.timestamp)
    return Math.floor(t / 1000) === Math.floor(ts / 1000) && (a.tx_hash || a.signature) !== excludeSig
  }).map((x) => { const a = x.attributes || x; return { price: Number(a.price_to_in_usd ?? a.price_usd ?? a.price ?? 0) } }).filter((x) => x.price > 0)
}
