// Grade a fill against the market that existed when it landed.
// Reference price: trades in the same second from other wallets, else the 1s candle before the fill.
// bps is the cost against that reference for the trade's side: positive means the trader did worse
// than the market (paid more on a buy, received less on a sell), negative means better.
export function gradeFill({ paidPriceUsd, side = 'buy', sameSecond = [], previousCandle = null }) {
  const peer = sameSecond.filter((t) => t.price > 0)
  const peerAvg = peer.length ? peer.reduce((s, t) => s + t.price, 0) / peer.length : null
  const reference = peerAvg ?? (previousCandle && previousCandle.close > 0 ? previousCandle.close : null)
  if (!reference || !paidPriceUsd) return { ok: false, reason: 'no reference price' }
  const raw = (paidPriceUsd / reference - 1) * 10000
  const bps = side === 'sell' ? -raw : raw
  const grade = bps <= 25 ? 'A' : bps <= 75 ? 'B' : bps <= 150 ? 'C' : 'D'
  return { ok: true, reference, peerTrades: peer.length, bps: Math.round(bps), grade, side: side === 'sell' ? 'sell' : 'buy', source: peerAvg ? 'peer_trades_same_second' : 'previous_1s_candle' }
}
