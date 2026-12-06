/**
 * Corvo Flash Study Automation Engine
 *
 * Continuously harvests Solana pool cohorts and CoinGecko top_traders ledgers
 * behind an explicit per-cycle API budget, merges new launches into the local
 * dataset without discarding historical windows, exposes private telemetry &
 * snapshot endpoints, and pushes updates to the web tier sync endpoint.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const ENV_FILE = process.env.STUDY_ENGINE_ENV || ".env";
if (fs.existsSync(ENV_FILE) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(ENV_FILE);
}

const CG_BASE = (process.env.CG_BASE || "https://pro-api.coingecko.com/api/v3").replace(/\/+$/, "");
const CG_HEADER = process.env.CG_HEADER || "x-cg-pro-api-key";
const CG_API_KEY = process.env.CG_API_KEY || "";

const DATA_PATH = path.resolve(process.cwd(), process.env.STUDY_DATA_PATH || "data/study.json");
const LISTEN_HOST = process.env.STUDY_ENGINE_HOST || "127.0.0.1";
const LISTEN_PORT = Number(process.env.STUDY_ENGINE_PORT || 3488);
const SYNC_TARGET_URL = (process.env.STUDY_SYNC_TARGET_URL || "").trim();
const SYNC_TOKEN = (process.env.STUDY_SYNC_TOKEN || "").trim();

const INTERVAL_MS = Math.max(300_000, Number(process.env.STUDY_INTERVAL_MS || 1_800_000));
const BATCH_TOKENS = Math.max(5, Math.min(80, Number(process.env.STUDY_BATCH_TOKENS || 18)));
const BOOT_BATCH_TOKENS = Math.max(BATCH_TOKENS, Math.min(120, Number(process.env.STUDY_BOOT_BATCH || 50)));
const MAX_TOKENS_STORED = Math.max(80, Math.min(500, Number(process.env.STUDY_MAX_TOKENS || 240)));
const REQUEST_GAP_MS = Math.max(180, Number(process.env.STUDY_REQUEST_GAP_MS || 240));
const DAILY_CALL_CAP = Math.max(50, Number(process.env.STUDY_DAILY_CALL_CAP || 750));
const REFRESH_AGE_MS = Math.max(3_600_000, Number(process.env.STUDY_REFRESH_AGE_MS || 21_600_000));

const PNL_CEILING = Number(process.env.BOT_PNL_CEILING_USD || 1_000_000);
const BAL_CEILING = Number(process.env.BOT_BALANCE_CEILING || 100_000_000);
const TRADE_CEILING = Number(process.env.BOT_TRADE_CEILING || 5_000);

const SKIP_SYMBOLS = new Set([
  "SOL",
  "WSOL",
  "USDC",
  "USDT",
  "CASH",
  "PYUSD",
  "EURC",
  "USDS",
  "FDUSD",
  "DAI",
  "WETH",
  "WBTC",
  "JITO",
  "JITOSOL",
  "MSOL",
  "BSOL",
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = {
  running: false,
  cyclesCompleted: 0,
  lastRunAt: null,
  nextRunAt: null,
  lastTriggerAt: 0,
  lastAdded: 0,
  lastCalls: 0,
  dailyDateUtc: new Date().toISOString().slice(0, 10),
  dailyCallsToday: 0,
  lastSyncOk: null,
  lastError: null,
  snapshotMeta: readSnapshotMeta(),
};

function trackDailyBudget(delta = 0) {
  const today = new Date().toISOString().slice(0, 10);
  if (state.dailyDateUtc !== today) {
    state.dailyDateUtc = today;
    state.dailyCallsToday = 0;
  }
  state.dailyCallsToday += delta;
  return state.dailyCallsToday < DAILY_CALL_CAP;
}

function readSnapshotMeta() {
  try {
    if (!fs.existsSync(DATA_PATH)) {
      return { generated: null, totalTokens: 0, tokensWithTraders: 0, rows: 0 };
    }
    const raw = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
    const tokens = Array.isArray(raw.tokens) ? raw.tokens : [];
    const rows = Array.isArray(raw.rows) ? raw.rows : [];
    return {
      generated: raw.generated || null,
      totalTokens: tokens.length,
      tokensWithTraders: tokens.filter((t) => Number(t.traders) > 0).length,
      rows: rows.length,
    };
  } catch {
    return { generated: null, totalTokens: 0, tokensWithTraders: 0, rows: 0 };
  }
}

function loadExistingStudy() {
  if (!fs.existsSync(DATA_PATH)) {
    return { generated: new Date().toISOString(), calls: 0, tokens: [], rows: [] };
  }
  const raw = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
  return {
    generated: raw.generated || new Date().toISOString(),
    calls: Number(raw.calls || 0),
    tokens: Array.isArray(raw.tokens) ? raw.tokens : [],
    rows: Array.isArray(raw.rows) ? raw.rows : [],
  };
}

function writeStudyAtomic(payload) {
  fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
  const tmp = `${DATA_PATH}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(payload), "utf8");
  fs.renameSync(tmp, DATA_PATH);
  state.snapshotMeta = {
    generated: payload.generated,
    totalTokens: payload.tokens.length,
    tokensWithTraders: payload.tokens.filter((t) => Number(t.traders) > 0).length,
    rows: payload.rows.length,
  };
}

function tokensMatchHeader(reqToken) {
  if (!SYNC_TOKEN) return true;
  if (!reqToken || typeof reqToken !== "string") return false;
  const a = Buffer.from(SYNC_TOKEN, "utf8");
  const b = Buffer.from(reqToken.trim(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function findTraders(node) {
  if (Array.isArray(node)) {
    if (
      node.length &&
      typeof node[0] === "object" &&
      node[0] &&
      ("address" in node[0] || "wallet_address" in node[0])
    ) {
      return node;
    }
    for (const v of node) {
      const r = findTraders(v);
      if (r) return r;
    }
    return null;
  }
  if (node && typeof node === "object") {
    for (const v of Object.values(node)) {
      const r = findTraders(v);
      if (r) return r;
    }
  }
  return null;
}

function cleanSymbol(name, address) {
  const first = String(name || "")
    .split("/")[0]
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 24);
  if (!first || first === "N/A") {
    return `${String(address || "").slice(0, 6)}...`;
  }
  return first;
}

async function fetchCg(endpoint, metrics, attempt = 1) {
  if (!CG_API_KEY) {
    throw new Error("CG_API_KEY missing in study engine environment");
  }
  if (!trackDailyBudget(0)) {
    return { ok: false, status: 429, json: null };
  }
  trackDailyBudget(1);
  metrics.calls += 1;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const res = await fetch(`${CG_BASE}${endpoint}`, {
      headers: {
        [CG_HEADER]: CG_API_KEY,
        accept: "application/json",
      },
      signal: ctrl.signal,
    });
    const json = await res.json().catch(() => null);
    if ((res.status === 429 || res.status >= 500) && attempt <= 2) {
      await sleep(900 * attempt);
      return fetchCg(endpoint, metrics, attempt + 1);
    }
    await sleep(REQUEST_GAP_MS);
    if (!res.ok) {
      return { ok: false, status: res.status, json };
    }
    return { ok: true, status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

async function discoverCandidateTokens(metrics, isBoot) {
  const feeds = [
    "/onchain/pools/megafilter?networks=solana&checks=good_gt_score&sort=h24_volume_usd_desc",
    "/onchain/networks/solana/trending_pools?page=1",
    "/onchain/networks/solana/new_pools?page=1",
  ];
  if (isBoot) {
    feeds.push(
      "/onchain/networks/solana/pools?page=1",
      "/onchain/networks/solana/pools?page=2",
      "/onchain/networks/solana/pools?page=3"
    );
  }

  const byToken = new Map();
  for (const ep of feeds) {
    const r = await fetchCg(ep, metrics).catch(() => ({ ok: false, status: 0, json: null }));
    if (!r.ok || !Array.isArray(r.json?.data)) continue;
    for (const p of r.json.data) {
      const a = p.attributes || {};
      const tid = String(p.relationships?.base_token?.data?.id || "").split("_").pop();
      const pool = String(a.address || "");
      if (!tid || !pool) continue;
      const symbol = cleanSymbol(a.name, tid);
      if (SKIP_SYMBOLS.has(symbol.toUpperCase())) continue;
      const reserveUsd = Number(a.reserve_in_usd || 0);
      const volume24hUsd = Number(a.volume_usd?.h24 || 0);
      if (reserveUsd < 2_500 && volume24hUsd < 1_000) continue;

      const existing = byToken.get(tid);
      if (!existing || reserveUsd > existing.reserveUsd) {
        byToken.set(tid, {
          token: tid,
          symbol,
          pool,
          created: a.pool_created_at || new Date().toISOString(),
          reserveUsd,
          volume24hUsd,
        });
      }
    }
  }
  return Array.from(byToken.values());
}

function buildFinalPayload(tokenMap, rowMap, totalCalls) {
  const allTokens = Array.from(tokenMap.values());
  const withTraders = allTokens
    .filter((t) => Number(t.traders) > 0)
    .sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
  const withoutTraders = allTokens
    .filter((t) => Number(t.traders) <= 0)
    .sort((a, b) => Date.parse(b.created) - Date.parse(a.created));

  // Keep balanced chronological window capped at MAX_TOKENS_STORED, preserving ledgered pools first
  let keptWithTraders = withTraders;
  if (keptWithTraders.length > MAX_TOKENS_STORED) {
    const headKeep = Math.floor(MAX_TOKENS_STORED * 0.45);
    const tailKeep = MAX_TOKENS_STORED - headKeep;
    keptWithTraders = [...withTraders.slice(0, headKeep), ...withTraders.slice(-tailKeep)];
  }
  const remainingSlots = Math.max(0, MAX_TOKENS_STORED - keptWithTraders.length);
  const keptTokens = [...keptWithTraders, ...withoutTraders.slice(0, remainingSlots)];
  const keptTokenIds = new Set(keptTokens.map((t) => t.token));

  const rows = [];
  for (const r of rowMap.values()) {
    if (!keptTokenIds.has(r.token)) continue;
    const bot =
      Number(r.realized) > PNL_CEILING ||
      Number(r.balance) > BAL_CEILING ||
      Number(r.buys) + Number(r.sells) > TRADE_CEILING;
    const win = Number(r.realized) > 0;
    rows.push({ ...r, bot, win });
  }

  const rowsByToken = new Map();
  for (const r of rows) {
    const list = rowsByToken.get(r.token) || [];
    list.push(r);
    rowsByToken.set(r.token, list);
  }

  const cleanRows = rows.filter((r) => !r.bot);
  const byWallet = new Map();
  for (const r of cleanRows) {
    const e = byWallet.get(r.address) || { address: r.address, wins: 0, tokens: new Set(), pnl: 0 };
    e.tokens.add(r.token);
    if (r.win) e.wins += 1;
    e.pnl += r.realized;
    byWallet.set(r.address, e);
  }
  const wallets = Array.from(byWallet.values()).map((w) => ({
    ...w,
    tokens: w.tokens.size,
    repeat: w.wins >= 2,
  }));
  const winners = wallets.filter((w) => w.wins >= 1);

  const normalizedTokens = keptTokens.map((t) => {
    const allTokenRows = rowsByToken.get(t.token) || [];
    const cleanTokenRows = allTokenRows.filter((r) => !r.bot);
    const sorted = [...cleanTokenRows].sort((a, b) => b.realized - a.realized);
    const totalProfit = sorted.reduce((s, r) => s + Math.max(0, r.realized), 0);
    const top1 = Math.max(0, sorted[0]?.realized || 0);
    const top5 = sorted.slice(0, 5).reduce((s, r) => s + Math.max(0, r.realized), 0);
    return {
      token: t.token,
      symbol: t.symbol,
      pool: t.pool,
      created: t.created,
      status: t.status || 200,
      traders: allTokenRows.length > 0 ? allTokenRows.length : Number(t.traders || 0),
      winners: cleanTokenRows.filter((r) => r.win).length,
      tracked: cleanTokenRows.length,
      totalProfit,
      top1Share: totalProfit > 0 ? top1 / totalProfit : 0,
      top5Share: totalProfit > 0 ? top5 / totalProfit : 0,
      lastFetchedAt: t.lastFetchedAt || undefined,
    };
  });

  return {
    generated: new Date().toISOString(),
    calls: totalCalls,
    tokens: normalizedTokens,
    rows,
    wallets,
    summary: {
      tokens: normalizedTokens.filter((t) => t.traders > 0).length,
      totalPolled: normalizedTokens.length,
      rawTraders: rows.length,
      bots: rows.length - cleanRows.length,
      wallets: wallets.length,
      winners: winners.length,
      repeatWinners: winners.filter((w) => w.repeat).length,
      oneHit: winners.filter((w) => w.wins === 1).length,
    },
  };
}

async function pushToTarget(payload) {
  if (!SYNC_TARGET_URL || !SYNC_TOKEN) {
    state.lastSyncOk = null;
    return;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(SYNC_TARGET_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-study-sync-token": SYNC_TOKEN,
      },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    state.lastSyncOk = res.ok;
    if (!res.ok) {
      state.lastError = `Sync push HTTP ${res.status}`;
    }
  } catch (err) {
    state.lastSyncOk = false;
    state.lastError = err instanceof Error ? err.message : "Sync push failed";
  } finally {
    clearTimeout(timer);
  }
}

async function runCycle(isBoot = false) {
  if (state.running) return;
  state.running = true;
  state.lastError = null;
  const metrics = { calls: 0 };

  try {
    const existing = loadExistingStudy();
    const tokenMap = new Map();
    for (const t of existing.tokens) {
      tokenMap.set(t.token, { ...t });
    }
    const rowMap = new Map();
    for (const r of existing.rows) {
      rowMap.set(`${r.token}:${r.address}`, { ...r });
    }

    const nowMs = Date.now();
    const candidates = await discoverCandidateTokens(metrics, isBoot);
    const missing = candidates.filter((c) => {
      const prev = tokenMap.get(c.token);
      return !prev || Number(prev.traders || 0) <= 0;
    });
    const refreshes = candidates.filter((c) => {
      const prev = tokenMap.get(c.token);
      if (!prev || Number(prev.traders || 0) <= 0) return false;
      const lastFetchMs = Date.parse(prev.lastFetchedAt || existing.generated || "");
      return !Number.isFinite(lastFetchMs) || nowMs - lastFetchMs >= REFRESH_AGE_MS;
    });

    const budgetRemaining = Math.max(0, DAILY_CALL_CAP - state.dailyCallsToday);
    const limit = Math.min(isBoot ? BOOT_BATCH_TOKENS : BATCH_TOKENS, budgetRemaining);
    const queue = [...missing, ...refreshes].slice(0, limit);
    let addedWithTraders = 0;

    for (const cand of queue) {
      if (!trackDailyBudget(0)) break;
      const res = await fetchCg(
        `/onchain/networks/solana/tokens/${encodeURIComponent(cand.token)}/top_traders?sort=realized_pnl_usd_desc`,
        metrics
      ).catch(() => ({ ok: false, status: 0, json: null }));

      const traders = res.ok ? findTraders(res.json) : null;
      const hadTradersBefore = Number(tokenMap.get(cand.token)?.traders || 0) > 0;

      if (traders && traders.length > 0) {
        if (!hadTradersBefore) addedWithTraders += 1;
        for (const w of traders) {
          const address = String(w.address || w.wallet_address || "").trim();
          if (!address) continue;
          rowMap.set(`${cand.token}:${address}`, {
            token: cand.token,
            symbol: cand.symbol,
            address,
            realized: Number(w.realized_pnl_usd ?? 0),
            unrealized: Number(w.unrealized_pnl_usd ?? 0),
            buys: Number(w.total_buy_count ?? w.buy_count ?? 0),
            sells: Number(w.total_sell_count ?? w.sell_count ?? 0),
            balance: Number(w.token_balance ?? 0),
            avgBuy: Number(w.avg_buy_price_usd ?? 0),
            avgSell: Number(w.avg_sell_price_usd ?? 0),
          });
        }
        tokenMap.set(cand.token, {
          token: cand.token,
          symbol: cand.symbol,
          pool: cand.pool,
          created: cand.created,
          status: res.status || 200,
          traders: traders.length,
          lastFetchedAt: new Date().toISOString(),
        });
      } else if (!tokenMap.has(cand.token)) {
        tokenMap.set(cand.token, {
          token: cand.token,
          symbol: cand.symbol,
          pool: cand.pool,
          created: cand.created,
          status: res.status || 404,
          traders: 0,
          lastFetchedAt: new Date().toISOString(),
        });
      }
    }

    const totalCalls = Number(existing.calls || 0) + metrics.calls;
    const payload = buildFinalPayload(tokenMap, rowMap, totalCalls);
    writeStudyAtomic(payload);
    await pushToTarget(payload);

    state.cyclesCompleted += 1;
    state.lastRunAt = payload.generated;
    state.lastAdded = addedWithTraders;
    state.lastCalls = metrics.calls;
    console.log(
      `[study-engine] cycle=${state.cyclesCompleted} calls=${metrics.calls} added=${addedWithTraders} ledgered=${payload.summary.tokens}/${payload.summary.totalPolled} rows=${payload.rows.length} sync=${state.lastSyncOk}`
    );
  } catch (err) {
    state.lastError = err instanceof Error ? err.message : "Study engine cycle failed";
    console.error("[study-engine] cycle error:", state.lastError);
  } finally {
    state.running = false;
    state.nextRunAt = new Date(Date.now() + INTERVAL_MS).toISOString();
  }
}

function startHttpServer() {
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || "/").split("?")[0];

    if (req.method === "GET" && urlPath === "/health") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(
        JSON.stringify({
          ok: true,
          running: state.running,
          generated: state.snapshotMeta.generated,
          totalTokens: state.snapshotMeta.totalTokens,
          tokensWithTraders: state.snapshotMeta.tokensWithTraders,
          rows: state.snapshotMeta.rows,
          cyclesCompleted: state.cyclesCompleted,
          lastRunAt: state.lastRunAt,
          nextRunAt: state.nextRunAt,
          lastAdded: state.lastAdded,
          lastCalls: state.lastCalls,
          dailyCallsToday: state.dailyCallsToday,
          dailyCallCap: DAILY_CALL_CAP,
          lastSyncOk: state.lastSyncOk,
          lastError: state.lastError,
        })
      );
      return;
    }

    if (req.method === "GET" && urlPath === "/study.json") {
      if (!tokensMatchHeader(req.headers["x-study-sync-token"])) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "UNAUTHORIZED" }));
        return;
      }
      if (!fs.existsSync(DATA_PATH)) {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "NOT_FOUND" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      fs.createReadStream(DATA_PATH).pipe(res);
      return;
    }

    if (req.method === "POST" && urlPath === "/trigger") {
      if (!tokensMatchHeader(req.headers["x-study-sync-token"])) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "UNAUTHORIZED" }));
        return;
      }
      const now = Date.now();
      if (state.running || now - state.lastTriggerAt < 60_000) {
        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, accepted: false, running: state.running }));
        return;
      }
      state.lastTriggerAt = now;
      void runCycle(false);
      res.writeHead(202, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, accepted: true }));
      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "NOT_FOUND" }));
  });

  server.listen(LISTEN_PORT, LISTEN_HOST, () => {
    console.log(`[study-engine] listening on http://${LISTEN_HOST}:${LISTEN_PORT}`);
  });
}

const isOnce = process.argv.includes("--once");

if (isOnce) {
  runCycle(true).then(() => process.exit(0));
} else {
  startHttpServer();
  void runCycle(true);
  setInterval(() => {
    void runCycle(false);
  }, INTERVAL_MS);
}
