// Simulate a Solana buy end to end: Jupiter quote, swap tx, RPC simulation. No signing, no spend.
import fs from 'node:fs'
const env = Object.fromEntries(fs.readFileSync('.env','utf8').split('\n').filter(l=>l.includes('=')&&!l.startsWith('#')).map(l=>[l.slice(0,l.indexOf('=')).trim(),l.slice(l.indexOf('=')+1).trim()]))
const TOKEN = process.argv[2]
const SOL_USD = Number(process.argv[3] || 0)
const SIZE_USD = Number(process.argv[4] || 25)
const WALLET = process.argv[5]
const RPC = env.SOLANA_RPC_URL
const WSOL = 'So11111111111111111111111111111111111111112'
if (!TOKEN || !WALLET) { console.error('usage: node scripts/simulate-buy.mjs <token> <solUsd> <sizeUsd> <wallet>'); process.exit(1) }

const lamports = SOL_USD > 0 ? Math.floor((SIZE_USD / SOL_USD) * 1e9) : Math.floor(0.0001 * 1e9)
console.log('size', SIZE_USD, 'USD =', lamports, 'lamports')

const qr = await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${WSOL}&outputMint=${TOKEN}&amount=${lamports}&slippageBps=50`)
const q = await qr.json()
if (!q.outAmount) { console.log('quote failed', JSON.stringify(q).slice(0,200)); process.exit(2) }
console.log('quote out', q.outAmount, 'impact', (q.priceImpactPct||'0'), 'route', (q.routePlan||[]).map(r=>r.swapInfo?.label).join('>'))

const sr = await fetch('https://lite-api.jup.ag/swap/v1/swap', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ quoteResponse:q, userPublicKey:WALLET, wrapAndUnwrapSol:true, dynamicComputeUnitLimit:true }) })
const s = await sr.json()
if (!s.swapTransaction) { console.log('swap build failed', JSON.stringify(s).slice(0,200)); process.exit(3) }

const sim = await fetch(RPC, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ jsonrpc:'2.0', id:1, method:'simulateTransaction', params:[ s.swapTransaction, { encoding:'base64', sigVerify:false, replaceRecentBlockhash:true, commitment:'processed' } ] }) })
const sj = await sim.json()
const v = sj.result?.value
if (!v) { console.log('sim rpc error', JSON.stringify(sj).slice(0,240)); process.exit(4) }
console.log('sim err', v.err)
console.log('units', v.unitsConsumed, 'logs', (v.logs||[]).length)
for (const l of (v.logs||[]).slice(-6)) console.log(' ', l.slice(0,120))
