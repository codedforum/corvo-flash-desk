import "server-only";
import {
  SOL_MINT,
  STABLE_MINTS,
  costOf,
  driftPct,
  letterForBps,
  routeLabel,
  summarize,
  adviceFor,
} from "../../lib/audit.mjs";
import type { AuditSummaryShape } from "../../lib/audit.mjs";
import { serverCache } from "./cache";
import { getConfig } from "./config";
import { noteRpcFail, noteRpcOk, rankedRpcEndpoints } from "./solana-endpoints";
import type { AuditFill, AuditSource, WalletAuditResult } from "./audit-types";

const WSOL_MINT = SOL_MINT;

interface TokenBalanceRow {
  accountIndex?: number;
  mint?: string;
  owner?: string;
  uiTokenAmount?: { uiAmount?: number | null; amount?: string; decimals?: number };
}

interface AccountKey {
  pubkey?: string;
}

interface ParsedTransaction {
  blockTime?: number | null;
  transaction?: {
    message?: {
      accountKeys?: Array<string | AccountKey>;
      header?: { numRequiredSignatures?: number };
      instructions?: Array<{ programId?: string }>;
    };
  };
  meta?: {
    fee?: number;
    err?: unknown;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: TokenBalanceRow[];
    postTokenBalances?: TokenBalanceRow[];
    innerInstructions?: Array<{ instructions?: Array<{ programId?: string }> }>;
  };
}

interface SignatureRow {
  signature: string;
  blockTime?: number | null;
  err?: unknown;
}

interface ParsedSwap {
  sig: string;
  tsMs: number;
  side: "buy" | "sell" | "swap";
  dust?: boolean;
  mint: string;
  tokenAmount: number;
  counterMint: string;
  counterAmount: number;
  programs: string[];
  feeLamports: number;
  priorityLamports: number;
}

type Series = Array<[number, number]>;

const TX_SWAP_CACHE_MAX = 1500;
const TX_SWAP_CACHE_TTL_MS = 6 * 3600_000;
const txSwapCache = new Map<string, { swap: ParsedSwap | null; createdAt: number }>();

function getCachedTxSwap(wallet: string, sig: string): ParsedSwap | null | undefined {
  const key = `${wallet}:${sig}`;
  const hit = txSwapCache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.createdAt > TX_SWAP_CACHE_TTL_MS) {
    txSwapCache.delete(key);
    return undefined;
  }
  return hit.swap;
}

function setCachedTxSwap(wallet: string, sig: string, swap: ParsedSwap | null): void {
  const key = `${wallet}:${sig}`;
  if (txSwapCache.size >= TX_SWAP_CACHE_MAX && !txSwapCache.has(key)) {
    const oldest = txSwapCache.keys().next().value;
    if (oldest) txSwapCache.delete(oldest);
  }
  txSwapCache.set(key, { swap, createdAt: Date.now() });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function uniqueRpcEndpoints(): string[] {
  return rankedRpcEndpoints().map((e) => e.url);
}

async function solanaRpc<T>(
  method: string,
  params: unknown[],
  maxPrimary429Retries = 3
): Promise<{ result: T | null; status: number; fromFallback: boolean }> {
  const cfg = getConfig();
  const endpoints = uniqueRpcEndpoints();
  let lastStatus = 502;
  for (let epIdx = 0; epIdx < endpoints.length; epIdx += 1) {
    const url = endpoints[epIdx];
    const retries = epIdx === 0 ? maxPrimary429Retries : 1;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const started = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(8000, cfg.UPSTREAM_TIMEOUT_MS * 2));
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          cache: "no-store",
          signal: controller.signal,
        });
        lastStatus = res.status;
        if (res.status === 429) {
          noteRpcFail(url, res.status);
          if (attempt < retries) {
            const retryAfterSec = Number(res.headers.get("retry-after") || "0");
            const waitMs =
              Number.isFinite(retryAfterSec) && retryAfterSec > 0
                ? Math.min(3000, retryAfterSec * 1000)
                : 500 * (attempt + 1);
            await sleep(waitMs);
            continue;
          }
          break;
        }
        if (!res.ok) {
          noteRpcFail(url, res.status);
          break;
        }
        const json = (await res.json()) as { result?: T; error?: { message?: string } };
        if (json.result !== undefined) {
          noteRpcOk(url, Date.now() - started);
          return { result: json.result, status: res.status, fromFallback: epIdx > 0 };
        }
        noteRpcFail(url, 502);
        break;
      } catch {
        noteRpcFail(url, 0);
        if (attempt < retries) await sleep(250 * (attempt + 1));
      } finally {
        clearTimeout(timer);
      }
    }
  }
  return { result: null, status: lastStatus, fromFallback: false };
}

async function fetchTransactionsBatch(
  sigs: string[]
): Promise<{ results: Map<string, ParsedTransaction | null>; failed: string[] }> {
  const cfg = getConfig();
  const results = new Map<string, ParsedTransaction | null>();
  const remaining = [...sigs];
  const endpoints = uniqueRpcEndpoints();

  if (remaining.length > 1) {
    const CHUNK = 5;
    for (const batchUrl of endpoints) {
      if (!remaining.length) break;
      let batchSupported = true;
      const stillUnfetched: string[] = [];
      for (let i = 0; i < remaining.length; i += CHUNK) {
        const chunk = remaining.slice(i, i + CHUNK);
        let chunkDone = false;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const started = Date.now();
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), Math.min(10_000, cfg.UPSTREAM_TIMEOUT_MS * 2));
          try {
            const payload = chunk.map((sig, idx) => ({
              jsonrpc: "2.0",
              id: idx,
              method: "getTransaction",
              params: [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }],
            }));
            const res = await fetch(batchUrl, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
              cache: "no-store",
              signal: controller.signal,
            });
            if (res.status === 429) {
              noteRpcFail(batchUrl, res.status);
              await sleep(600 * (attempt + 1));
              continue;
            }
            if (res.status === 400 || res.status === 403) {
              batchSupported = false;
              break;
            }
            if (!res.ok) {
              noteRpcFail(batchUrl, res.status);
              break;
            }
            const json = (await res.json()) as Array<{ id?: number; result?: ParsedTransaction | null; error?: unknown }>;
            if (!Array.isArray(json)) {
              batchSupported = false;
              break;
            }
            noteRpcOk(batchUrl, Date.now() - started);
            const byId = new Map(json.map((item) => [item.id, item]));
            for (let idx = 0; idx < chunk.length; idx += 1) {
              const item = byId.get(idx);
              if (item && !item.error && item.result !== undefined) {
                results.set(chunk[idx], item.result);
              } else {
                stillUnfetched.push(chunk[idx]);
              }
            }
            chunkDone = true;
            break;
          } catch {
            noteRpcFail(batchUrl, 0);
            if (attempt === 0) await sleep(300);
          } finally {
            clearTimeout(timer);
          }
        }
        if (!batchSupported) {
          stillUnfetched.push(...remaining.slice(i));
          break;
        }
        if (!chunkDone) {
          stillUnfetched.push(...chunk);
        }
        if (i + CHUNK < remaining.length) await sleep(220);
      }
      remaining.length = 0;
      remaining.push(...stillUnfetched);
    }
  }

  const failed: string[] = [];
  if (remaining.length) {
    let cursor = 0;
    const workers = Math.min(2, remaining.length);
    await Promise.all(
      Array.from({ length: workers }, async () => {
        while (cursor < remaining.length) {
          const sig = remaining[cursor++];
          const txRes = await solanaRpc<ParsedTransaction>("getTransaction", [
            sig,
            { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" },
          ]);
          if (txRes.result) results.set(sig, txRes.result);
          else failed.push(sig);
          if (cursor < remaining.length) await sleep(80);
        }
      })
    );
  }

  return { results, failed };
}

function accountKeysOf(tx: ParsedTransaction): string[] {
  const keys = tx.transaction?.message?.accountKeys ?? [];
  return keys.map((k) => (typeof k === "string" ? k : k.pubkey ?? ""));
}

function programsOf(tx: ParsedTransaction): string[] {
  const list: string[] = [];
  for (const ix of tx.transaction?.message?.instructions ?? []) if (ix.programId) list.push(ix.programId);
  for (const inner of tx.meta?.innerInstructions ?? []) {
    for (const ix of inner.instructions ?? []) if (ix.programId) list.push(ix.programId);
  }
  return [...new Set(list)];
}

function mintDeltas(tx: ParsedTransaction, wallet: string): Map<string, number> {
  const delta = new Map<string, number>();
  const add = (mint: string | undefined, amount: number | null) => {
    if (!mint || amount === null) return;
    delta.set(mint, (delta.get(mint) ?? 0) + amount);
  };
  for (const row of tx.meta?.postTokenBalances ?? []) {
    if (row.owner !== wallet) continue;
    add(row.mint, toNum(row.uiTokenAmount?.uiAmount));
  }
  for (const row of tx.meta?.preTokenBalances ?? []) {
    if (row.owner !== wallet) continue;
    const amount = toNum(row.uiTokenAmount?.uiAmount);
    add(row.mint, amount === null ? null : -amount);
  }
  return delta;
}

function parseSwap(sig: string, tx: ParsedTransaction, wallet: string): ParsedSwap | null {
  const meta = tx.meta;
  if (!meta || meta.err) return null;
  const tsMs = (tx.blockTime ?? 0) * 1000;
  if (!tsMs) return null;

  const deltas = mintDeltas(tx, wallet);
  const keys = accountKeysOf(tx);
  const walletIndex = keys.indexOf(wallet);
  if (walletIndex < 0) return null;

  const feeLamports = Number(meta.fee ?? 0);
  const pre = meta.preBalances?.[walletIndex] ?? 0;
  const post = meta.postBalances?.[walletIndex] ?? 0;
  // Add the fee back: the swap moved the balance, the fee is a separate cost.
  const solDelta = post - pre + feeLamports;

  // Closing a token account refunds its rent and opening one pays rent. Neither is a swap receipt,
  // and a refund is about 2,039,280 lamports, which is larger than a dust trade and would otherwise
  // read as a huge profit.
  const closed = new Set<number>();
  for (const row of meta.preTokenBalances ?? []) {
    if (row.owner !== wallet || row.accountIndex === undefined) continue;
    const stillOpen = (meta.postTokenBalances ?? []).some((p) => p.accountIndex === row.accountIndex);
    if (!stillOpen) closed.add(row.accountIndex);
  }
  const opened = (meta.postTokenBalances ?? []).filter((row) => {
    if (row.owner !== wallet || row.accountIndex === undefined) return false;
    return !(meta.preTokenBalances ?? []).some((p) => p.accountIndex === row.accountIndex);
  }).length;
  const rentLamports = 2_039_280;
  const swapSolLamports = solDelta - closed.size * rentLamports + opened * rentLamports;
  const solLeg = swapSolLamports / 1e9;
  if (Math.abs(solLeg) > 1e-9) {
    deltas.set(WSOL_MINT, (deltas.get(WSOL_MINT) ?? 0) + solLeg);
  }

  const legs = [...deltas.entries()]
    .filter(([, amount]) => Math.abs(amount) > 1e-9)
    .map(([mint, amount]) => ({ mint, amount }));
  if (legs.length !== 2) return null;

  const received = legs.filter((l) => l.amount > 0);
  const sent = legs.filter((l) => l.amount < 0);
  if (received.length !== 1 || sent.length !== 1) {
    // A sold-out token account closes, the rent comes back, and for a dust sale that refund is larger
    // than the proceeds, so both legs read as negatives with no clear counter leg. Keep the row and
    // mark it dust, because hiding it would look like the fill never happened.
    const wsol = legs.find((l) => l.mint === WSOL_MINT);
    const token = legs.find((l) => l.mint !== WSOL_MINT);
    if (legs.length === 2 && received.length === 0 && wsol && token && Math.abs(wsol.amount) < 0.05) {
      return {
        sig,
        tsMs,
        side: "sell",
        mint: token.mint,
        tokenAmount: Math.abs(token.amount),
        counterMint: WSOL_MINT,
        counterAmount: 0,
        programs: programsOf(tx),
        feeLamports,
        priorityLamports: Math.max(0, feeLamports - 5000 * Math.max(1, tx.transaction?.message?.header?.numRequiredSignatures ?? 1)),
        dust: true,
      };
    }
    return null;
  }

  const inLeg = received[0];
  const outLeg = sent[0];
  const isStable = (m: string) => STABLE_MINTS.has(m) || m === WSOL_MINT;
  const tokenLeg = !isStable(inLeg.mint) ? inLeg : !isStable(outLeg.mint) ? outLeg : inLeg;
  const counterLeg = tokenLeg === inLeg ? outLeg : inLeg;
  const side: ParsedSwap["side"] =
    tokenLeg === inLeg ? (outLeg.mint === WSOL_MINT || STABLE_MINTS.has(outLeg.mint) ? "buy" : "swap") : "sell";

  const sigs = tx.transaction?.message?.header?.numRequiredSignatures ?? 1;
  const baseFee = 5000 * Math.max(1, sigs);
  return {
    sig,
    tsMs,
    side,
    mint: tokenLeg.mint,
    tokenAmount: Math.abs(tokenLeg.amount),
    counterMint: counterLeg.mint,
    counterAmount: Math.abs(counterLeg.amount),
    programs: programsOf(tx),
    feeLamports,
    priorityLamports: Math.max(0, feeLamports - baseFee),
  };
}

interface PricedPoint {
  price: number;
  candleTsMs: number;
}

function pricePoint(series: Series, tsMs: number): PricedPoint | null {
  if (!series.length) return null;
  const target = tsMs / 1000;
  let lo = 0;
  let hi = series.length - 1;
  let best: [number, number] | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid][0] <= target) {
      best = series[mid];
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best ? { price: best[1], candleTsMs: best[0] * 1000 } : null;
}

async function tokenSeries(mint: string, timeframe: "minute" | "hour", limit: number, sources: AuditSource[]): Promise<Series> {
  const key = `audit:ohlcv:${mint}:${timeframe}`;
  const res = await serverCache.getOrFetch(
    key,
    300_000,
    async () => {
      const cfg = getConfig();
      const path = `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/ohlcv/${timeframe}?aggregate=1&limit=${limit}&currency=usd`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), cfg.UPSTREAM_TIMEOUT_MS);
      try {
        const r = await fetch(`${cfg.CG_BASE.replace(/\/+$/, "")}${path}`, {
          headers: { accept: "application/json", [cfg.CG_HEADER]: cfg.CG_API_KEY },
          cache: "no-store",
          signal: controller.signal,
        });
        if (!r.ok) {
          sources.push({ label: `${timeframe} candles`, endpoint: path, status: r.status });
          return [] as Series;
        }
        const json = (await r.json()) as { data?: { attributes?: { ohlcv_list?: number[][] } } };
        const list = json.data?.attributes?.ohlcv_list ?? [];
        sources.push({ label: `${timeframe} candles`, endpoint: path, status: r.status });
        return list
          .map((row) => [Number(row[0]), Number(row[4])] as [number, number])
          .filter((row) => Number.isFinite(row[0]) && Number.isFinite(row[1]) && row[1] > 0)
          .sort((a, b) => a[0] - b[0]);
      } catch {
        sources.push({ label: `${timeframe} candles`, endpoint: path, status: 502 });
        return [] as Series;
      } finally {
        clearTimeout(timer);
      }
    },
    { allowStaleOnError: true }
  );
  return (res.data ?? []) as Series;
}

async function solSeries(fromMs: number, toMs: number, sources: AuditSource[]): Promise<Series> {
  const from = Math.floor(fromMs / 1000);
  const to = Math.ceil(toMs / 1000);
  const key = `audit:sol:${Math.floor(from / 3600)}:${Math.ceil(to / 3600)}`;
  const res = await serverCache.getOrFetch(
    key,
    600_000,
    async () => {
      const cfg = getConfig();
      const path = `/coins/solana/market_chart/range?vs_currency=usd&from=${from}&to=${to}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), cfg.UPSTREAM_TIMEOUT_MS);
      try {
        const r = await fetch(`${cfg.CG_BASE.replace(/\/+$/, "")}${path}`, {
          headers: { accept: "application/json", [cfg.CG_HEADER]: cfg.CG_API_KEY },
          cache: "no-store",
          signal: controller.signal,
        });
        sources.push({ label: "SOL price history", endpoint: path, status: r.status });
        if (!r.ok) return [] as Series;
        const json = (await r.json()) as { prices?: number[][] };
        return (json.prices ?? [])
          .map((row) => [Math.floor(Number(row[0]) / 1000), Number(row[1])] as [number, number])
          .filter((row) => Number.isFinite(row[0]) && Number.isFinite(row[1]) && row[1] > 0)
          .sort((a, b) => a[0] - b[0]);
      } catch {
        sources.push({ label: "SOL price history", endpoint: path, status: 502 });
        return [] as Series;
      } finally {
        clearTimeout(timer);
      }
    },
    { allowStaleOnError: true }
  );
  return (res.data ?? []) as Series;
}

async function tokenSymbol(mint: string): Promise<string> {
  if (mint === WSOL_MINT) return "SOL";
  if (STABLE_MINTS.has(mint)) return "USDC";
  const res = await serverCache.getOrFetch(
    `audit:sym:${mint}`,
    600_000,
    async () => {
      const cfg = getConfig();
      try {
        const r = await fetch(`${cfg.CG_BASE.replace(/\/+$/, "")}/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/info`, {
          headers: { accept: "application/json", [cfg.CG_HEADER]: cfg.CG_API_KEY },
          cache: "no-store",
          signal: AbortSignal.timeout(cfg.UPSTREAM_TIMEOUT_MS),
        });
        if (!r.ok) return "";
        const json = (await r.json()) as { data?: { attributes?: { symbol?: string } } };
        return String(json.data?.attributes?.symbol ?? "").slice(0, 12);
      } catch {
        return "";
      }
    },
    { allowStaleOnError: true }
  );
  const sym = String(res.data ?? "").trim();
  return sym || mint.slice(0, 4).toUpperCase();
}

export async function auditWallet(wallet: string, limit = 6): Promise<WalletAuditResult> {
  const take = Math.max(1, Math.min(25, limit));
  const walletCacheKey = `audit:wallet:${wallet}:${take}`;
  const cachedAudit = serverCache.get<WalletAuditResult>(walletCacheKey);
  if (cachedAudit && cachedAudit.isFresh) {
    return cachedAudit.entry.value;
  }

  const cfg = getConfig();
  const sources: AuditSource[] = [];
  const notes: string[] = [];

  const sigCacheKey = `audit:sigs:${wallet}`;
  const cachedSigs = serverCache.get<{ rows: SignatureRow[]; truncated: boolean }>(sigCacheKey);
  let sigRows: SignatureRow[] = [];
  let sigStatus = 200;
  let sigTruncated = false;

  if (cachedSigs && cachedSigs.isFresh && !cachedSigs.entry.value.truncated) {
    sigRows = cachedSigs.entry.value.rows;
  } else {
    const endpoints = uniqueRpcEndpoints();
    let bestRows: SignatureRow[] = [];
    let bestStatus = 502;
    for (const url of endpoints) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), Math.min(8000, cfg.UPSTREAM_TIMEOUT_MS * 2));
        try {
          const res = await fetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "getSignaturesForAddress",
              params: [wallet, { limit: 100 }],
            }),
            cache: "no-store",
            signal: controller.signal,
          });
          bestStatus = res.status;
          if (res.status === 429 && attempt === 0) {
            await sleep(500);
            continue;
          }
          if (!res.ok) break;
          const json = (await res.json()) as { result?: SignatureRow[] };
          const valid = (json.result ?? []).filter((s) => !s.err && s.blockTime);
          if (valid.length > bestRows.length) {
            bestRows = valid;
            sigStatus = res.status;
          }
          break;
        } catch {
          if (attempt === 0) await sleep(200);
        } finally {
          clearTimeout(timer);
        }
      }
      // PublicNode free tier caps getSignaturesForAddress at 2 rows; keep checking if <= 2.
      if (bestRows.length > 2) break;
    }
    sigRows = bestRows;
    if (!sigRows.length) sigStatus = bestStatus;
    sigTruncated = sigRows.length > 0 && sigRows.length <= 2 && bestStatus === 429;
    if (sigRows.length > 2) {
      serverCache.set(sigCacheKey, { rows: sigRows, truncated: false }, 60_000);
    }
  }
  sources.push({ label: "Wallet signatures", endpoint: "solana:getSignaturesForAddress", status: sigStatus });
  const sigs = sigRows;
  if (!sigs.length) {
    return {
      wallet,
      fetchedAt: new Date().toISOString(),
      window: { from: null, to: null, signatures: 0 },
      fills: [],
      summary: summarize([]) as AuditSummaryShape as WalletAuditResult["summary"],
      advice: adviceFor(summarize([]) as AuditSummaryShape, []),
      notes: [
        sigStatus >= 400
          ? "Solana RPC is rate-limited right now. Try again in a moment."
          : "No confirmed transactions for this wallet on the configured RPC.",
      ],
      sources,
    };
  }
  if (sigTruncated) {
    notes.push("Primary Solana RPC was rate-limited, so fallback RPC returned only the most recent transactions.");
  }

  const swaps: ParsedSwap[] = [];
  let skipped = 0;
  let rpcFailed = 0;
  let scanned = 0;
  const scanLimit = Math.min(sigs.length, Math.max(take * 2 + 6, 16));
  const queue = sigs.slice(0, scanLimit);

  const WINDOW = 16;
  for (let start = 0; start < queue.length && swaps.length < take; start += WINDOW) {
    const slice = queue.slice(start, start + WINDOW);
    const uncached: string[] = [];
    for (const row of slice) {
      const cached = getCachedTxSwap(wallet, row.signature);
      if (cached === undefined) uncached.push(row.signature);
    }

    const fetched = uncached.length
      ? await fetchTransactionsBatch(uncached)
      : { results: new Map<string, ParsedTransaction | null>(), failed: [] as string[] };
    const failedSet = new Set(fetched.failed);

    for (const row of slice) {
      if (swaps.length >= take) break;
      scanned += 1;
      const cached = getCachedTxSwap(wallet, row.signature);
      if (cached !== undefined) {
        if (cached) swaps.push(cached);
        else skipped += 1;
        continue;
      }
      if (failedSet.has(row.signature)) {
        rpcFailed += 1;
        continue;
      }
      const tx = fetched.results.get(row.signature);
      if (!tx) {
        rpcFailed += 1;
        continue;
      }
      const parsed = parseSwap(row.signature, tx, wallet);
      setCachedTxSwap(wallet, row.signature, parsed);
      if (parsed) swaps.push(parsed);
      else skipped += 1;
    }
  }

  sources.push({
    label: "Transactions",
    endpoint: "solana:getTransaction",
    status: rpcFailed > 0 && !swaps.length ? 502 : 200,
  });
  if (skipped) {
    notes.push(
      `${skipped} ${skipped === 1 ? "transaction was" : "transactions were"} setup, approval or transfer calls, not two-leg swaps.`
    );
  }
  if (rpcFailed) {
    notes.push(
      `${rpcFailed} ${rpcFailed === 1 ? "transaction" : "transactions"} could not be fetched from Solana RPC (rate limited); try again or lower the fill limit.`
    );
  }
  if (!swaps.length) {
    return {
      wallet,
      fetchedAt: new Date().toISOString(),
      window: { from: null, to: null, signatures: scanned },
      fills: [],
      summary: summarize([]) as AuditSummaryShape as WalletAuditResult["summary"],
      advice: adviceFor(summarize([]) as AuditSummaryShape, []),
      notes: [...notes, "No two-leg swaps found in this window."],
      sources,
    };
  }

  swaps.sort((a, b) => b.tsMs - a.tsMs);
  const fromMs = Math.min(...swaps.map((s) => s.tsMs));
  const toMs = Math.max(...swaps.map((s) => s.tsMs)) + 24 * 3600 * 1000 + 3600 * 1000;

  const mints = [...new Set(swaps.flatMap((s) => [s.mint, s.counterMint]))].filter(
    (m) => m !== WSOL_MINT && !STABLE_MINTS.has(m)
  );
  const uniqueMints = mints.slice(0, 8);
  if (mints.length > uniqueMints.length) {
    const extra = mints.length - uniqueMints.length;
    notes.push(`${extra} extra ${extra === 1 ? "token" : "tokens"} skipped to stay inside the API budget.`);
  }

  const [solPrices, symbolPairs, seriesPairs] = await Promise.all([
    solSeries(fromMs - 3600_000, toMs, sources),
    Promise.all(uniqueMints.map(async (m) => [m, await tokenSymbol(m)] as const)),
    Promise.all(
      uniqueMints.map(async (m) => {
        const [minute, hour] = await Promise.all([
          tokenSeries(m, "minute", 1000, sources),
          tokenSeries(m, "hour", 200, sources),
        ]);
        return [m, { minute, hour }] as const;
      })
    ),
  ]);
  const symbols = new Map(symbolPairs);
  const series = new Map(seriesPairs);

  const pricePointOf = (mint: string, tsMs: number): PricedPoint | null => {
    if (STABLE_MINTS.has(mint)) return { price: 1, candleTsMs: tsMs };
    if (mint === WSOL_MINT) return pricePoint(solPrices, tsMs);
    const s = series.get(mint);
    if (!s) return null;
    return pricePoint(s.minute, tsMs) ?? pricePoint(s.hour, tsMs);
  };

  const fills: AuditFill[] = swaps.map((s) => {
    const tokenPoint = pricePointOf(s.mint, s.tsMs);
    const counterPoint = pricePointOf(s.counterMint, s.tsMs);
    const tokenPrice = tokenPoint?.price ?? null;
    const counterPrice = counterPoint?.price ?? null;
    const solPrice = pricePoint(solPrices, s.tsMs)?.price ?? null;

    let paidUsd: number | null = null;
    let receivedUsd: number | null = null;
    if (tokenPrice !== null && counterPrice !== null) {
      if (s.side === "sell") {
        paidUsd = s.tokenAmount * tokenPrice;
        receivedUsd = s.counterAmount * counterPrice;
      } else {
        paidUsd = s.counterAmount * counterPrice;
        receivedUsd = s.tokenAmount * tokenPrice;
      }
    }
    // Under five cents the counter leg is inside rent and fee noise, so it is reported, not graded.
    const dust = Boolean(s.dust) || (paidUsd !== null && paidUsd < 0.05);
    const cost = !dust && paidUsd !== null && receivedUsd !== null ? costOf(paidUsd, receivedUsd) : null;
    const later = (ms: number, kind: "minute" | "hour") => {
      const set = series.get(s.mint);
      if (!set) return null;
      return pricePoint(kind === "minute" ? set.minute : set.hour, s.tsMs + ms)?.price ?? null;
    };
    const fiveMin = later(5 * 60_000, "minute");
    const oneHour = later(3600_000, "minute") ?? later(3600_000, "hour");
    const oneDay = later(24 * 3600_000, "hour");

    return {
      sig: s.sig,
      ts: new Date(s.tsMs).toISOString(),
      side: s.side,
      symbol: symbols.get(s.mint) ?? s.mint.slice(0, 4).toUpperCase(),
      mint: s.mint,
      tokenAmount: s.tokenAmount,
      counterMint: s.counterMint,
      counterSymbol: s.counterMint === WSOL_MINT ? "SOL" : symbols.get(s.counterMint) ?? (STABLE_MINTS.has(s.counterMint) ? "USDC" : s.counterMint.slice(0, 4)),
      counterAmount: s.counterAmount,
      paidUsd,
      receivedUsd,
      dust,
      costUsd: cost ? cost.costUsd : null,
      bps: cost ? cost.bps : null,
      grade: cost ? letterForBps(cost.bps) : null,
      route: routeLabel(s.programs),
      feeUsd: solPrice !== null ? (s.feeLamports / 1e9) * solPrice : null,
      priorityFeeUsd: solPrice !== null ? (s.priorityLamports / 1e9) * solPrice : null,
      priceUsd: tokenPrice,
      counterPriceUsd: counterPrice,
      priceCandleTs: tokenPoint ? new Date(tokenPoint.candleTsMs).toISOString() : null,
      drift5mPct: driftPct(tokenPrice, fiveMin),
      drift1hPct: driftPct(tokenPrice, oneHour),
      drift24hPct: driftPct(tokenPrice, oneDay),
      txUrl: `${cfg.SOLANA_EXPLORER_TX_BASE.replace(/\/+$/, "")}/${s.sig}`,
    };
  });

  const summary = summarize(
    fills.map((f) => ({
      sig: f.sig,
      symbol: f.symbol,
      paidUsd: f.paidUsd,
      costUsd: f.costUsd,
      bps: f.bps,
      grade: f.grade,
      route: f.route,
      feeUsd: f.feeUsd,
      priorityFeeUsd: f.priorityFeeUsd,
      drift5mPct: f.drift5mPct,
      drift1hPct: f.drift1hPct,
      drift24hPct: f.drift24hPct,
    }))
  ) as AuditSummaryShape;

  // Newest first regardless of how the RPC batched them.
  fills.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));

  const unpriced = fills.filter((f) => f.bps === null && !f.dust).length;
  const dusted = fills.filter((f) => f.dust).length;
  if (unpriced) {
    notes.push(
      `${unpriced} ${unpriced === 1 ? "fill" : "fills"} could not be priced because CoinGecko had no candle covering that minute.`
    );
  }
  if (dusted) {
    notes.push(
      `${dusted} dust ${dusted === 1 ? "fill was" : "fills were"} priced but not graded, because a closed token account refunds about 0.002 SOL of rent, which is larger than the proceeds.`
    );
  }

  const result: WalletAuditResult = {
    wallet,
    fetchedAt: new Date().toISOString(),
    window: {
      from: new Date(Math.min(...swaps.map((s) => s.tsMs))).toISOString(),
      to: new Date(Math.max(...swaps.map((s) => s.tsMs))).toISOString(),
      signatures: scanned,
    },
    fills,
    summary: summary as unknown as WalletAuditResult["summary"],
    advice: adviceFor(summary, fills),
    notes,
    sources,
  };

  if (rpcFailed === 0 && !sigTruncated) {
    serverCache.set(walletCacheKey, result, 60_000);
  }

  return result;
}
