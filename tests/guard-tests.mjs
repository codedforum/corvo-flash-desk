// Guard tests against a local build. BASE points at the baseline or the fix build; nothing touches production.
const BASE = process.env.BASE || 'http://localhost:3291';
const results = [];
let n = 0;
const ipHdr = (ip) => ({ 'x-real-ip': ip, 'x-forwarded-for': ip });
const rec = (name, pass, detail) => { results.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name} :: ${detail}`); };
const post = (path, body, headers = {}) => fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body), redirect: 'manual' });
const WSOL = 'So11111111111111111111111111111111111111112';
const paper = (wallet = WSOL) => ({ venue: 'paper', targetAsset: WSOL, contraAsset: WSOL, qtyAtomic: '1000', funderAddress: wallet, sizeUsd: 1 });

// 1. Rate limit cannot be reset by rotating a client supplied X-Forwarded-For first hop (nginx appends the real peer).
{
  // Rotate the client supplied first hop past the configured cap. If the limiter
  // trusted it every request would look new and none would ever trip.
  const codes = [];
  for (let i = 0; i < 300; i++) {
    const r = await fetch(BASE + '/api/health', {
      headers: { 'x-real-ip': '9.9.9.9', 'x-forwarded-for': `10.0.${Math.floor(i / 250)}.${i % 250}, 9.9.9.9` },
    });
    codes.push(r.status);
  }
  const limited = codes.filter((c) => c === 429).length;
  rec(
    'rate-limit ignores spoofed XFF first hop',
    limited > 0,
    `${codes.length - limited} allowed then ${limited} limited`
  );
}
// 2. Cross-site writes are refused, same-origin writes still work.
{
  const evil = await post('/api/flash/order', paper(), { ...ipHdr('8.8.1.1'), origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' });
  rec('cross-site POST refused', evil.status === 403, `status ${evil.status}`);
  const evil2 = await post('/api/flash/order', paper(), { ...ipHdr('8.8.1.2'), origin: 'https://evil.example' });
  rec('foreign Origin POST refused (no fetch metadata)', evil2.status === 403, `status ${evil2.status}`);
  const same = await post('/api/flash/order', paper(), { ...ipHdr('8.8.1.3'), origin: BASE, 'sec-fetch-site': 'same-origin' });
  rec('same-origin POST allowed', same.status === 200, `status ${same.status}`);
}
// 3. Forged Jupiter receipts do not count toward the daily cap.
{
  const before = await (await fetch(BASE + '/api/flash/status', { headers: ipHdr('8.8.2.1') })).json();
  const fakeSig = '5'.repeat(88);
  const r1 = await post('/api/flash/order', { venue: 'jupiter', targetAsset: WSOL, contraAsset: WSOL, qtyAtomic: '1', funderAddress: '6FE294omNqwoL6Bb9KGSdMisaBYGYoKESSY9JjK5L7w6', sizeUsd: 400, txSignature: fakeSig }, ipHdr('8.8.2.2'));
  const j1 = await r1.json().catch(() => ({}));
  const r2 = await post('/api/flash/order', { venue: 'jupiter', targetAsset: WSOL, contraAsset: WSOL, qtyAtomic: '1', funderAddress: '6FE294omNqwoL6Bb9KGSdMisaBYGYoKESSY9JjK5L7w6', sizeUsd: 400 }, ipHdr('8.8.2.3'));
  const after = await (await fetch(BASE + '/api/flash/status', { headers: ipHdr('8.8.2.4') })).json();
  rec('receipt without signature rejected', r2.status === 400, `status ${r2.status}`);
  rec('unverifiable receipt stored as UNVERIFIED', j1?.order?.status === 'UNVERIFIED', `status ${r1.status} order.status ${j1?.order?.status}`);
  rec('daily spend unchanged by forged receipt', before.dailySpendUsd === after.dailySpendUsd, `${before.dailySpendUsd} -> ${after.dailySpendUsd}`);
}
// 4. A real mainnet swap signature: wrong funder is refused, right funder is CONFIRMED.
{
  const sig = 'f9k3rSjNrezrJzGds32Zhz6unGYWPyGZFSKPs7DY91zJF6TDqbJEmxSF1g7QJDXD5LejnwhVYucrFWZJdPaz6h9';
  const wrong = await post('/api/flash/order', { venue: 'jupiter', targetAsset: WSOL, contraAsset: WSOL, qtyAtomic: '1', funderAddress: '4hyLDRFfLJXASSjLnfjDS7jAMdBU8apoDkdfRo4eqah4', sizeUsd: 1, txSignature: sig }, ipHdr('8.8.3.1'));
  rec('receipt signed by another wallet refused', wrong.status === 400, `status ${wrong.status}`);
  const right = await post('/api/flash/order', { venue: 'jupiter', targetAsset: WSOL, contraAsset: WSOL, qtyAtomic: '1', funderAddress: '6FE294omNqwoL6Bb9KGSdMisaBYGYoKESSY9JjK5L7w6', sizeUsd: 1, txSignature: sig }, ipHdr('8.8.3.2'));
  const rj = await right.json().catch(() => ({}));
  rec('real signer receipt CONFIRMED', rj?.order?.status === 'CONFIRMED', `status ${right.status} order.status ${rj?.order?.status}`);
}
// 5. Paper spam cannot evict real rows.
{
  for (let i = 0; i < 260; i++) await post('/api/flash/order', paper(), ipHdr(`8.9.${i % 250}.${1 + Math.floor(i / 250)}`));
  const r = await (await fetch(BASE + '/api/flash/order?wallet=6FE294omNqwoL6Bb9KGSdMisaBYGYoKESSY9JjK5L7w6', { headers: ipHdr('8.8.4.1') })).json();
  const real = (r.orders || []).filter((o) => o.venue !== 'paper').length;
  const all = await (await fetch(BASE + '/api/flash/order', { headers: ipHdr('8.8.4.2') })).json();
  rec('real rows survive paper flood', real >= 1, `real rows for wallet ${real}, paper rows listed ${(all.orders || []).length}`);
}
// 6. Engine refresh is throttled across visitors.
{
  await post('/api/study/engine', {}, ipHdr('8.8.5.1'));
  const r = await post('/api/study/engine', {}, ipHdr('8.8.5.2'));
  const j = await r.json().catch(() => ({}));
  rec('engine trigger cooldown', typeof j.nextTriggerInSec === 'number' && j.nextTriggerInSec > 0, `nextTriggerInSec ${j.nextTriggerInSec}`);
}
// 7. Unknown API path answers JSON; legacy static pages redirect.
{
  const r = await fetch(BASE + '/api/does-not-exist', { headers: ipHdr('8.8.6.1') });
  rec('unknown API path is JSON 404', r.status === 404 && /json/.test(r.headers.get('content-type') || ''), `${r.status} ${r.headers.get('content-type')}`);
  for (const [p, dest] of [['/index.html', '/'], ['/gate.html', '/trade?panel=gate'], ['/methodology.html', '/methodology']]) {
    const x = await fetch(BASE + p, { redirect: 'manual', headers: ipHdr('8.8.6.2') });
    rec(`legacy ${p} redirects`, [301, 308].includes(x.status) && (x.headers.get('location') || '').endsWith(dest), `${x.status} ${x.headers.get('location')}`);
  }
}
// 8. Oversized brain payload refused before any model call.
{
  const big = JSON.stringify({ mode: 'gate', subject: 'X', facts: { blob: 'a'.repeat(20000) } });
  const r = await post('/api/brain', big, ipHdr('8.8.7.1'));
  rec('oversized brain payload refused', r.status === 413, `status ${r.status}`);
}
// 9. Setup builder does not echo library errors.
{
  const r = await post('/api/flash/setup-tx', { funder: '6FE294omNqwoL6Bb9KGSdMisaBYGYoKESSY9JjK5L7w6', orderMessage: `DFS|m=${WSOL}|t=1000`, ataSetupIxs: [{ programId: 'not-a-key', accounts: [], data: '' }] }, ipHdr('8.8.8.1'));
  const j = await r.json().catch(() => ({}));
  rec('setup-tx hides internal errors', r.status === 422 && j.error === 'Could not build setup transaction', `status ${r.status} error "${j.error}"`);
}

// 10. Default per-IP cap in source is 240/min. Local test env still uses 5 so the spoof test can trip it.
{
  const { readFileSync } = await import('node:fs');
  const cfg = readFileSync(new URL('../src/lib/config.ts', import.meta.url), 'utf8');
  rec('default rate limit is 240/min', /RATE_LIMIT_PER_MIN:[\s\S]*?default\(240\)/.test(cfg), 'src/lib/config.ts');
}
// 11. Autopsy GETs send a short HTTP cache; refresh stays uncached.
{
  const r = await fetch(BASE + '/api/study/autopsy', { headers: ipHdr('8.8.9.1') });
  const cc = r.headers.get('cache-control') || '';
  rec('autopsy list Cache-Control max-age=45', r.status === 200 && /max-age=45/.test(cc) && /stale-while-revalidate/.test(cc), `${r.status} ${cc}`);
  const r2 = await fetch(BASE + '/api/study/autopsy?refresh=true', { headers: ipHdr('8.8.9.2') });
  const cc2 = r2.headers.get('cache-control') || '';
  rec('autopsy refresh is no-store', /no-store/.test(cc2), `${r2.status} ${cc2}`);
  const list = await r.json().catch(() => ({}));
  const pool = Array.isArray(list.tokens) && list.tokens[0]?.pool;
  if (pool) {
    const d = await fetch(BASE + `/api/study/autopsy/${encodeURIComponent(pool)}`, { headers: ipHdr('8.8.9.3') });
    const ccd = d.headers.get('cache-control') || '';
    rec('autopsy detail Cache-Control max-age=45', d.status === 200 && /max-age=45/.test(ccd), `${d.status} ${ccd}`);
  } else {
    rec('autopsy detail Cache-Control max-age=45', false, 'no pool in autopsy list');
  }
}
// 12. Telegram login fails closed when no bot token is configured (no bridge to another product).
{
  const begin = await post('/api/tg-wallet/begin', {}, ipHdr('8.8.10.1'));
  const bj = await begin.json().catch(() => ({}));
  rec('tg begin fails closed without token', begin.status === 503 && bj.code === 'TG_AUTH_NOT_CONFIGURED', `status ${begin.status} code ${bj.code}`);
  const poll = await post('/api/tg-wallet/poll', { code: 'AAAAAAAAAAAA', secret: 'x'.repeat(16) }, ipHdr('8.8.10.2'));
  const pj = await poll.json().catch(() => ({}));
  rec('tg poll fails closed without token', poll.status === 503 && pj.code === 'TG_AUTH_NOT_CONFIGURED', `status ${poll.status} code ${pj.code}`);
  const st = await (await fetch(BASE + '/api/flash/status', { headers: ipHdr('8.8.10.3') })).json();
  rec('flash status hides telegram as unconfigured', st.tgAuthConfigured === false, `tgAuthConfigured ${st.tgAuthConfigured}`);
}

console.log(`\n${results.filter((r) => r.pass).length}/${results.length} passed`);
await import('node:fs').then((fs) => fs.writeFileSync(process.env.OUT || 'guard-results.json', JSON.stringify(results, null, 2)));
