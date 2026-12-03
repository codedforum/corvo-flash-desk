import fs from 'node:fs'
const env=Object.fromEntries(fs.readFileSync('.env','utf8').split('\n').filter(l=>l.includes('=')&&!l.startsWith('#')).map(l=>[l.slice(0,l.indexOf('=')).trim(),l.slice(l.indexOf('=')+1).trim()]))
const H={[env.CG_HEADER]:env.CG_API_KEY,accept:'application/json'}
const T=process.argv[2]
const get=async p=>{const r=await fetch(env.CG_BASE+p,{headers:H});const j=await r.json().catch(()=>null);return{status:r.status,json:j}}
const info=await get(`/onchain/networks/solana/tokens/${T}/info`)
const a=info.json?.data?.attributes||{}
console.log('info',info.status,'keys:',Object.keys(a).join(','))
for(const k of ['mint_authority','freeze_authority','holders','total_supply','decimals','name','symbol']) if(k in a) console.log(' ',k,'=',String(JSON.stringify(a[k])).slice(0,90))
for(const p of [`/onchain/networks/solana/tokens/${T}/holders`,`/onchain/networks/solana/tokens/${T}/holders?holders_type=all`,`/onchain/networks/solana/tokens/${T}/top_holders`]){
  const r=await get(p); const d=r.json?.data
  const rows=Array.isArray(d)?d:(d?.attributes?.holders||null)
  console.log('holders',p.split('/').pop(),r.status,rows?('n='+rows.length+' keys='+Object.keys(rows[0]||{}).join(',')):JSON.stringify(r.json?.status?.error_message||'').slice(0,60))
  if(rows&&rows.length)console.log('  top1',JSON.stringify(rows[0]).slice(0,150))
}
const pools=await get(`/onchain/networks/solana/tokens/${T}/pools`)
const p0=pools.json?.data?.[0]?.attributes||{}
console.log('pool',pools.status,'created',p0.pool_created_at,'liq',p0.reserve_in_usd,'vol24',p0.volume_usd?.h24)
