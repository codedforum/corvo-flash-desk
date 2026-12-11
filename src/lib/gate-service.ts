import "server-only";
import { evaluate, RULES, type GateCheckItem } from "../../lib/gate.mjs";
import { gradeFill, type GradeFillResult } from "../../lib/grade.mjs";
import { findTrade, tradesInSecond } from "../../lib/fills.mjs";
import { DEFAULTS as BOT_DEFAULTS } from "../../lib/botfilter.mjs";
import { serverCache } from "./cache";
import { getConfig } from "./config";
import { sanitizeHttpsUrl } from "./schemas";
import { getStudyOverview } from "./study-service";
import { findPersistedOrSeedFill } from "./proof-fills";
import { getSolanaMintSecurity, type SolanaMintSecurity } from "./solana-rpc";

const WSOL_MINT = "So11111111111111111111111111111111111111112";

interface CgFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
}

export async function fetchCgJson<T>(pathAndQuery: string, timeoutMs?: number): Promise<CgFetchResult<T>> {
  const cfg = getConfig();
  const base = cfg.CG_BASE.replace(/\/+$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs ?? cfg.UPSTREAM_TIMEOUT_MS);

  try {
    const res = await fetch(`${base}${pathAndQuery}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        [cfg.CG_HEADER]: cfg.CG_API_KEY,
      },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, status: res.status, data: null };
    }
    const json = (await res.json()) as T;
    return { ok: true, status: res.status, data: json };
  } catch {
    return { ok: false, status: 502, data: null };
  } finally {
    clearTimeout(timer);
  }
}

export interface GateSourceCall {
  label: string;
  endpoint: string;
  status: number;
}

export interface GateQuoteCheck {
  available: boolean;
  cgPriceUsd: number | null;
  routePriceUsd: number | null;
  gapBps: number | null;
  routeLabel: string | null;
  sizeDownRecommended: boolean;
  note: string;
}

export interface GateExitCheck {
  available: boolean;
  sellable: boolean;
  roundTripLossBps: number | null;
  exitRouteLabel: string | null;
  note: string;
}

export interface GateTopHolderItem {
  address: string;
  percentage: number;
  isPool: boolean;
  label: string | null;
}

export interface GateEvaluationResult {
  found: boolean;
  token: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  pool: string | null;
  poolName: string | null;
  poolLiquidity: number | null;
  poolCreatedAt: string | null;
  poolUrl: string | null;
  volume24hUsd?: number | null;
  priceChange24hPct?: number | null;
  buys24h?: number | null;
  sells24h?: number | null;
  priceUsd: number | null;
  gtScore: number | null;
  holdersCount: number | null;
  top10ExPoolPct: number | null;
  topHolders: GateTopHolderItem[];
  sizeUsd: number;
  pass: boolean;
  verdictStatus: "UNLOCKED" | "SIZE_DOWN" | "LOCKED";
  checks: GateCheckItem[];
  failed: string[];
  quoteCheck: GateQuoteCheck;
  solanaSecurity?: SolanaMintSecurity;
  exitCheck?: GateExitCheck;
  fetchedAt: string;
  attribution: string;
  attributionUrl: string;
  sourceRequests: GateSourceCall[];
}

export interface GateCandidateItem {
  token: string;
  symbol: string;
  name: string;
  pool: string;
  poolName: string;
  liquidityUsd: number;
  volume24hUsd: number;
  priceUsd: number;
  priceChange24hPct: number | null;
  buys24h: number;
  sells24h: number;
  createdAt: string | null;
  source: "megafilter" | "cohort";
  poolUrl: string | null;
}

export interface PoolTradeRow {
  signature: string;
  kind: "buy" | "sell";
  timestamp: string;
  priceUsd: number;
  volumeUsd: number;
  trader: string;
  txUrl: string | null;
}

export interface GradeFillResponse {
  found: boolean;
  error?: string;
  pool: string;
  sig: string;
  symbol?: string;
  fill?: Record<string, unknown>;
  graded?: GradeFillResult;
  candleResolution?: "second" | "minute" | "none";
  candleDisclaimer?: string;
  peerPrices?: Array<{ price: number }>;
  candles?: Array<{
    timestamp: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volumeUsd: number;
    containsFill: boolean;
  }>;
  txUrl?: string | null;
  poolUrl?: string | null;
  fetchedAt: string;
  attribution: string;
}

function toFiniteOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function getSolUsdPrice(): Promise<number | null> {
  const res = await serverCache.getOrFetch(
    "cg:simple:wsol-usd",
    30_000,
    async () => {
      const r = await fetchCgJson<{
        data?: { attributes?: { token_prices?: Record<string, string> } };
      }>(`/onchain/simple/networks/solana/token_price/${WSOL_MINT}`);
      const p = r.data?.data?.attributes?.token_prices?.[WSOL_MINT];
      return toFiniteOrNull(p);
    },
    { allowStaleOnError: true }
  );
  return res.data;
}

export async function evaluateTokenGate(
  token: string,
  sizeUsd: number,
  forceRefresh = false
): Promise<GateEvaluationResult> {
  const cfg = getConfig();
  const safeSize = Number.isFinite(sizeUsd) && sizeUsd >= 0 ? sizeUsd : 0;

  const infoEndpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(token)}/info`;
  const poolsEndpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(token)}/pools`;
  const holdersEndpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(token)}/top_holders?holders=20`;
  const priceEndpoint = `/onchain/simple/networks/solana/token_price/${encodeURIComponent(token)}`;

  const [tokenBundle, priceBundle] = await Promise.all([
    serverCache.getOrFetch(
      `gate:bundle:${token}`,
      cfg.GATE_CACHE_TTL_MS,
      async () => {
        const [infoRes, poolsRes, holdersRes] = await Promise.all([
          fetchCgJson<{ data?: { attributes?: Record<string, unknown> } }>(infoEndpoint),
          fetchCgJson<{
            data?: Array<{
              id?: string;
              attributes?: Record<string, unknown>;
              relationships?: {
                base_token?: { data?: { id?: string } };
                quote_token?: { data?: { id?: string } };
              };
            }>;
          }>(poolsEndpoint),
          fetchCgJson<{
            data?: {
              attributes?: {
                holders?: Array<Record<string, unknown>>;
              };
            };
          }>(holdersEndpoint),
        ]);
        return { infoRes, poolsRes, holdersRes };
      },
      { forceRefresh, allowStaleOnError: true }
    ),
    serverCache.getOrFetch(
      `gate:price:${token}`,
      15_000,
      async () => {
        return fetchCgJson<{
          data?: { attributes?: { token_prices?: Record<string, string> } };
        }>(priceEndpoint);
      },
      { forceRefresh, allowStaleOnError: true }
    ),
  ]);

  const { infoRes, poolsRes, holdersRes } = tokenBundle.data;
  const info = infoRes.data?.data?.attributes;
  const rawPools = Array.isArray(poolsRes.data?.data) ? poolsRes.data.data : [];
  const scorePool = (p: (typeof rawPools)[number]) => {
    const attr = p?.attributes as
      | (Record<string, unknown> & {
          volume_usd?: { h24?: string | number };
          transactions?: { h24?: { buys?: number; sells?: number } };
        })
      | undefined;
    const resUsd = toFiniteOrNull(attr?.reserve_in_usd) ?? 0;
    const vol24 = toFiniteOrNull(attr?.volume_usd?.h24) ?? 0;
    const tx24 =
      Number(attr?.transactions?.h24?.buys ?? 0) +
      Number(attr?.transactions?.h24?.sells ?? 0);
    const isBase = p?.relationships?.base_token?.data?.id === `solana_${token}`;
    const baseBoost = isBase ? 1.5 : 1.0;
    const organic = vol24 > 0 ? vol24 : resUsd * 0.01;
    return organic * (1 + Math.log10(Math.max(1, tx24) + 1)) * baseBoost;
  };
  const poolObj = [...rawPools].sort((a, b) => scorePool(b) - scorePool(a))[0];
  const pool = poolObj?.attributes;

  const sourceRequests: GateSourceCall[] = [
    { label: "Token Info", endpoint: infoEndpoint, status: infoRes.status },
    { label: "Token Pools", endpoint: poolsEndpoint, status: poolsRes.status },
    { label: "Top 20 Holders", endpoint: holdersEndpoint, status: holdersRes.status },
    { label: "Onchain Token Price", endpoint: priceEndpoint, status: priceBundle.data.status },
  ];

  if (!info) {
    return {
      found: false,
      token,
      symbol: "",
      name: "",
      imageUrl: null,
      pool: null,
      poolName: null,
      poolLiquidity: null,
      poolCreatedAt: null,
      poolUrl: null,
      priceUsd: null,
      gtScore: null,
      holdersCount: null,
      top10ExPoolPct: null,
      topHolders: [],
      sizeUsd: safeSize,
      pass: false,
      verdictStatus: "LOCKED",
      checks: [],
      failed: [],
      quoteCheck: {
        available: false,
        cgPriceUsd: null,
        routePriceUsd: null,
        gapBps: null,
        routeLabel: null,
        sizeDownRecommended: false,
        note: "Token info unavailable on Solana.",
      },
      fetchedAt: new Date().toISOString(),
      attribution: "Data by CoinGecko API",
      attributionUrl: cfg.COINGECKO_ATTRIBUTION_URL,
      sourceRequests,
    };
  }

  const rules = {
    mintRevoked: RULES.mintRevoked,
    freezeRevoked: RULES.freezeRevoked,
    maxTop10Pct: cfg.MAX_TOP10_PCT,
    maxDevPct: cfg.MAX_DEV_PCT,
    minPoolAgeMinutes: cfg.MIN_POOL_AGE_MIN,
    minLiquidityUsd: cfg.MIN_LIQUIDITY_USD,
  };

  const verdict = evaluate({ info, pool: pool || {}, sizeUsd: safeSize }, rules);

  const poolAddress = typeof pool?.address === "string" ? pool.address : null;
  const poolLiquidity = toFiniteOrNull(pool?.reserve_in_usd);
  const poolCreatedAt = typeof pool?.pool_created_at === "string" ? pool.pool_created_at : null;
  const poolName = typeof pool?.name === "string" ? pool.name : null;

  const rawPriceMap = priceBundle.data.data?.data?.attributes?.token_prices ?? {};
  const cgPriceUsd =
    toFiniteOrNull(rawPriceMap[token]) ?? toFiniteOrNull(pool?.base_token_price_usd);

  const rawHolders = holdersRes.data?.data?.attributes?.holders ?? [];
  const topHolders: GateTopHolderItem[] = rawHolders.slice(0, 12).map((h) => {
    const addr = String(h.address ?? h.wallet_address ?? "");
    const pct = toFiniteOrNull(h.percentage) ?? 0;
    const label = typeof h.label === "string" && h.label ? h.label : null;
    const isPool =
      (poolAddress !== null && addr === poolAddress) ||
      Boolean(label && /pool|raydium|orca|meteora|pump|amm/i.test(label));
    return { address: addr, percentage: pct, isPool, label };
  });

  const nonPoolTop10 = topHolders
    .filter((h) => !h.isPool)
    .slice(0, 10)
    .reduce((acc, h) => acc + h.percentage, 0);
  const top10ExPoolPct = topHolders.length > 0 ? Number(nonPoolTop10.toFixed(2)) : null;

  const decimals = Number(info.decimals ?? 6);
  let quoteCheck: GateQuoteCheck = {
    available: false,
    cgPriceUsd,
    routePriceUsd: null,
    gapBps: null,
    routeLabel: null,
    sizeDownRecommended: false,
    note: safeSize > 0 ? "Quote check pending." : "Enter an order size in USD to compare route quote vs CoinGecko.",
  };

  const solanaSecurityPromise = getSolanaMintSecurity(token).catch(() => ({
    checked: false,
    program: "unknown" as const,
    isToken2022: false,
    permanentDelegate: false,
    transferHook: false,
    nonTransferable: false,
    transferFeeBps: null,
    extensions: [],
    endpointLabel: "NONE",
  }));

  let exitCheck: GateExitCheck = {
    available: false,
    sellable: true,
    roundTripLossBps: null,
    exitRouteLabel: null,
    note: "Exit sellability check runs when buy quote succeeds.",
  };

  if (safeSize > 0 && cgPriceUsd && cgPriceUsd > 0 && Number.isFinite(decimals)) {
    try {
      const solUsd = await getSolUsdPrice();
      if (solUsd && solUsd > 0) {
        const lamports = Math.max(10_000, Math.floor((safeSize / solUsd) * 1e9));
        const jupBase = cfg.JUPITER_QUOTE_BASE.replace(/\/+$/, "");
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        try {
          const qr = await fetch(
            `${jupBase}/quote?inputMint=${WSOL_MINT}&outputMint=${encodeURIComponent(token)}&amount=${lamports}&slippageBps=50`,
            { cache: "no-store", signal: controller.signal }
          );
          if (qr.ok) {
            const q = (await qr.json()) as {
              outAmount?: string;
              routePlan?: Array<{ swapInfo?: { label?: string } }>;
            };
            const outAtoms = Number(q.outAmount ?? 0);
            if (outAtoms > 0) {
              const outTokens = outAtoms / Math.pow(10, decimals);
              const spentUsd = (lamports / 1e9) * solUsd;
              const routePriceUsd = spentUsd / outTokens;
              const gapBps = Math.round((routePriceUsd / cgPriceUsd - 1) * 10_000);
              const routeLabel =
                (q.routePlan ?? [])
                  .map((r) => r.swapInfo?.label)
                  .filter(Boolean)
                  .join(" > ") || "Jupiter Route";
              const sizeDownRecommended = gapBps > cfg.QUOTE_GAP_SIZE_DOWN_BPS;
              quoteCheck = {
                available: true,
                cgPriceUsd,
                routePriceUsd,
                gapBps,
                routeLabel,
                sizeDownRecommended,
                note: sizeDownRecommended
                  ? `Route quote is ${gapBps} bps above CoinGecko reference (threshold ${cfg.QUOTE_GAP_SIZE_DOWN_BPS} bps). Size down recommended.`
                  : `Route quote sits ${gapBps >= 0 ? `+${gapBps}` : gapBps} bps vs CoinGecko reference.`,
              };

              // Live round-trip Exit Sellability check: can we sell these exact tokens back to SOL?
              try {
                const sellCtrl = new AbortController();
                const sellTimer = setTimeout(() => sellCtrl.abort(), 2800);
                try {
                  const sr = await fetch(
                    `${jupBase}/quote?inputMint=${encodeURIComponent(token)}&outputMint=${WSOL_MINT}&amount=${Math.floor(outAtoms)}&slippageBps=100`,
                    { cache: "no-store", signal: sellCtrl.signal }
                  );
                  if (sr.ok) {
                    const sq = (await sr.json()) as {
                      outAmount?: string;
                      routePlan?: Array<{ swapInfo?: { label?: string } }>;
                    };
                    const backLamports = Number(sq.outAmount ?? 0);
                    if (backLamports > 0) {
                      const lossBps = Math.max(0, Math.round((1 - backLamports / lamports) * 10_000));
                      const exitLabel =
                        (sq.routePlan ?? [])
                          .map((r) => r.swapInfo?.label)
                          .filter(Boolean)
                          .join(" > ") || "Jupiter Exit";
                      exitCheck = {
                        available: true,
                        sellable: true,
                        roundTripLossBps: lossBps,
                        exitRouteLabel: exitLabel,
                        note: `Sellable back to SOL (${lossBps} bps round-trip spread via ${exitLabel}).`,
                      };
                    } else {
                      exitCheck = {
                        available: true,
                        sellable: false,
                        roundTripLossBps: null,
                        exitRouteLabel: null,
                        note: "No return route back to SOL at this size (possible unsellable / honeypot).",
                      };
                    }
                  }
                } finally {
                  clearTimeout(sellTimer);
                }
              } catch {
                // Keep exitCheck unavailable on transient timeout; never false-lock.
              }
            }
          } else {
            quoteCheck.note = `Route quote unavailable (HTTP ${qr.status}). CoinGecko price remains $${cgPriceUsd.toPrecision(4)}.`;
          }
        } finally {
          clearTimeout(timer);
        }
      }
    } catch {
      quoteCheck.note = "Route quote timed out. CoinGecko price feed unaffected.";
    }
  }

  const solanaSecurity = await solanaSecurityPromise;
  const finalChecks = [...verdict.checks];
  const finalFailed = [...verdict.failed];

  if (solanaSecurity.checked && solanaSecurity.isToken2022) {
    const extSafe = !solanaSecurity.permanentDelegate && !solanaSecurity.nonTransferable;
    finalChecks.push({
      id: "token2022_safety",
      label: "Token-2022 extensions safe",
      pass: extSafe,
      value: solanaSecurity.permanentDelegate
        ? "Permanent Delegate"
        : solanaSecurity.nonTransferable
        ? "Non-Transferable"
        : solanaSecurity.transferHook
        ? "Transfer Hook"
        : "Clean",
      limit: "No backdoor",
      raw: solanaSecurity.extensions.join(", ") || "clean",
    });
    if (!extSafe) {
      finalFailed.push("token2022_safety");
    }
  }

  const allPass = finalFailed.length === 0;
  const verdictStatus: GateEvaluationResult["verdictStatus"] = !allPass
    ? "LOCKED"
    : quoteCheck.sizeDownRecommended
    ? "SIZE_DOWN"
    : "UNLOCKED";

  const holdersInfo = info.holders as { count?: unknown } | undefined;
  const poolAttrExtra = pool as
    | (Record<string, unknown> & {
        volume_usd?: { h24?: unknown };
        price_change_percentage?: { h24?: unknown };
        transactions?: { h24?: { buys?: unknown; sells?: unknown } };
      })
    | undefined;

  return {
    found: true,
    token,
    symbol: String(info.symbol ?? "TOKEN"),
    name: String(info.name ?? info.symbol ?? "Solana Token"),
    imageUrl: sanitizeHttpsUrl(info.image_url),
    pool: poolAddress,
    poolName,
    poolLiquidity,
    poolCreatedAt,
    poolUrl: poolAddress
      ? sanitizeHttpsUrl(`${cfg.GECKOTERMINAL_POOL_LINK_BASE.replace(/\/+$/, "")}/solana/pools/${encodeURIComponent(poolAddress)}`)
      : null,
    volume24hUsd: toFiniteOrNull(poolAttrExtra?.volume_usd?.h24),
    priceChange24hPct: toFiniteOrNull(poolAttrExtra?.price_change_percentage?.h24),
    buys24h: toFiniteOrNull(poolAttrExtra?.transactions?.h24?.buys),
    sells24h: toFiniteOrNull(poolAttrExtra?.transactions?.h24?.sells),
    priceUsd: cgPriceUsd,
    gtScore: toFiniteOrNull(info.gt_score),
    holdersCount: toFiniteOrNull(holdersInfo?.count),
    top10ExPoolPct,
    topHolders,
    sizeUsd: safeSize,
    pass: allPass,
    verdictStatus,
    checks: finalChecks,
    failed: finalFailed,
    quoteCheck,
    solanaSecurity,
    exitCheck,
    fetchedAt: tokenBundle.cache.updatedAt,
    attribution: "Data by CoinGecko API",
    attributionUrl: cfg.COINGECKO_ATTRIBUTION_URL,
    sourceRequests,
  };
}

export async function listGateCandidates(): Promise<{
  candidates: GateCandidateItem[];
  fetchedAt: string;
  sourceEndpoint: string;
  attribution: string;
}> {
  const cfg = getConfig();
  const megafilterPath = `/onchain/pools/megafilter?networks=solana&include=base_token&checks=good_gt_score&reserve_in_usd_min=${cfg.MIN_LIQUIDITY_USD}&h24_volume_usd_min=5000`;

  const result = await serverCache.getOrFetch(
    "gate:megafilter:solana:v2",
    30_000,
    async () => {
      const res = await fetchCgJson<{
        data?: Array<{
          id?: string;
          attributes?: Record<string, unknown>;
          relationships?: { base_token?: { data?: { id?: string } } };
        }>;
      }>(megafilterPath);

      const items: GateCandidateItem[] = [];
      const seen = new Set<string>();
      const poolBase = cfg.GECKOTERMINAL_POOL_LINK_BASE.replace(/\/+$/, "");

      for (const p of res.data?.data ?? []) {
        const a = p.attributes ?? {};
        const poolAddr = String(a.address ?? p.id?.split("_").pop() ?? "");
        const baseId = p.relationships?.base_token?.data?.id ?? "";
        const tokenAddr = baseId.split("_").pop() ?? "";
        const priceUsd = Number(a.base_token_price_usd ?? 0);
        const liquidityUsd = Number(a.reserve_in_usd ?? 0);
        if (!tokenAddr || !poolAddr || seen.has(tokenAddr)) continue;
        if (!Number.isFinite(priceUsd) || priceUsd <= 0) continue;
        seen.add(tokenAddr);

        const volObj = a.volume_usd as { h24?: unknown } | undefined;
        const pctObj = a.price_change_percentage as { h24?: unknown } | undefined;
        const txObj = a.transactions as { h24?: { buys?: unknown; sells?: unknown } } | undefined;
        const rawName = String(a.name ?? "");
        const symbol = rawName.split(" / ")[0] || tokenAddr.slice(0, 6);

        items.push({
          token: tokenAddr,
          symbol,
          name: rawName || symbol,
          pool: poolAddr,
          poolName: rawName || `${symbol} / SOL`,
          liquidityUsd,
          volume24hUsd: Number(volObj?.h24 ?? 0),
          priceUsd,
          priceChange24hPct: toFiniteOrNull(pctObj?.h24),
          buys24h: Number(txObj?.h24?.buys ?? 0),
          sells24h: Number(txObj?.h24?.sells ?? 0),
          createdAt: typeof a.pool_created_at === "string" ? a.pool_created_at : null,
          source: "megafilter",
          poolUrl: sanitizeHttpsUrl(`${poolBase}/solana/pools/${encodeURIComponent(poolAddr)}`),
        });
        if (items.length >= 12) break;
      }

      return items;
    },
    { allowStaleOnError: true }
  );

  return {
    candidates: result.data,
    fetchedAt: result.cache.updatedAt,
    sourceEndpoint: megafilterPath,
    attribution: "Data by CoinGecko API",
  };
}

export async function getPoolRecentTrades(pool: string): Promise<{
  pool: string;
  trades: PoolTradeRow[];
  fetchedAt: string;
  sourceEndpoint: string;
  attribution: string;
}> {
  const cfg = getConfig();
  const txBase = cfg.SOLANA_EXPLORER_TX_BASE.replace(/\/+$/, "");
  const endpoint = `/onchain/networks/solana/pools/${encodeURIComponent(pool)}/trades`;

  const result = await serverCache.getOrFetch(
    `gate:pool-trades:${pool}`,
    15_000,
    async () => {
      const r = await fetchCgJson<{
        data?: Array<{ attributes?: Record<string, unknown> }>;
      }>(endpoint);
      const rows: PoolTradeRow[] = [];
      for (const item of r.data?.data ?? []) {
        const a = item.attributes ?? {};
        const sig = String(a.tx_hash ?? "");
        const ts = String(a.block_timestamp ?? "");
        if (!sig || !ts) continue;
        const kind = a.kind === "sell" ? "sell" : "buy";
        const priceUsd = Number(
          kind === "buy"
            ? a.price_to_in_usd ?? a.price_from_in_usd ?? 0
            : a.price_from_in_usd ?? a.price_to_in_usd ?? 0
        );
        rows.push({
          signature: sig,
          kind,
          timestamp: ts,
          priceUsd: Number.isFinite(priceUsd) ? priceUsd : 0,
          volumeUsd: Number(a.volume_in_usd ?? 0),
          trader: String(a.tx_from_address ?? ""),
          txUrl: sanitizeHttpsUrl(`${txBase}/${encodeURIComponent(sig)}`),
        });
        if (rows.length >= 20) break;
      }
      return rows;
    },
    { allowStaleOnError: true }
  );

  return {
    pool,
    trades: result.data,
    fetchedAt: result.cache.updatedAt,
    sourceEndpoint: endpoint,
    attribution: "Data by CoinGecko API",
  };
}

async function poolBaseSymbol(pool: string): Promise<string> {
  try {
    const res = await fetchCgJson<{ data?: { attributes?: { name?: string } } }>(
      `/onchain/networks/solana/pools/${encodeURIComponent(pool)}`
    );
    const name = res.data?.data?.attributes?.name;
    if (typeof name === "string" && name.includes("/")) return name.split("/")[0].trim();
  } catch {
    // fall through to the short pool address
  }
  return `${pool.slice(0, 4)}...${pool.slice(-4)}`;
}

export async function gradePoolFill(input: {
  pool: string;
  sig: string;
  paid?: number;
}): Promise<GradeFillResponse> {
  const cfg = getConfig();
  const { pool, sig, paid } = input;
  const tradesEndpoint = `/onchain/networks/solana/pools/${encodeURIComponent(pool)}/trades`;

  const tradesRes = await fetchCgJson<{
    data?: Array<Record<string, unknown>>;
  }>(tradesEndpoint);
  const trades = tradesRes.data?.data ?? [];
  const fill = findTrade(trades, sig);
  const txBase = cfg.SOLANA_EXPLORER_TX_BASE.replace(/\/+$/, "");
  const poolBase = cfg.GECKOTERMINAL_POOL_LINK_BASE.replace(/\/+$/, "");

  if (!fill) {
    const saved = findPersistedOrSeedFill(pool, sig);
    if (!saved) {
      return {
        found: false,
        error: "trade not found in pool feed",
        pool,
        sig,
        fetchedAt: new Date().toISOString(),
        attribution: "Data by CoinGecko API",
      };
    }

    const savedTs = Date.parse(saved.gradedAt);
    const fillSec = Number.isFinite(savedTs) ? Math.floor(savedTs / 1000) : Math.floor(Date.now() / 1000);
    const ohlcvRes = await serverCache.getOrFetch(
      `grade:ohlcv:${pool}:${fillSec}`,
      cfg.GRADE_CACHE_TTL_MS,
      async () => {
        const secPath = `/onchain/networks/solana/pools/${encodeURIComponent(pool)}/ohlcv/second?aggregate=1&before_timestamp=${fillSec + 3}&limit=10&currency=usd`;
        const sec = await fetchCgJson<{
          data?: { attributes?: { ohlcv_list?: Array<[number, number, number, number, number, number]> } };
        }>(secPath);
        const secList = sec.data?.data?.attributes?.ohlcv_list ?? [];
        if (secList.length > 0) {
          return { resolution: "second" as const, list: secList };
        }
        const minPath = `/onchain/networks/solana/pools/${encodeURIComponent(pool)}/ohlcv/minute?aggregate=1&before_timestamp=${fillSec + 60}&limit=10&currency=usd`;
        const min = await fetchCgJson<{
          data?: { attributes?: { ohlcv_list?: Array<[number, number, number, number, number, number]> } };
        }>(minPath);
        const minList = min.data?.data?.attributes?.ohlcv_list ?? [];
        if (minList.length > 0) {
          return { resolution: "minute" as const, list: minList };
        }
        return { resolution: "none" as const, list: [] as Array<[number, number, number, number, number, number]> };
      },
      { allowStaleOnError: true }
    );

    const candles = ohlcvRes.data.list
      .map((c) => ({
        timestamp: Number(c[0]) * 1000,
        open: Number(c[1]),
        high: Number(c[2]),
        low: Number(c[3]),
        close: Number(c[4]),
        volumeUsd: Number(c[5]),
        containsFill:
          ohlcvRes.data.resolution === "second"
            ? Number(c[0]) === fillSec
            : Math.abs(Number(c[0]) - fillSec) < 60,
      }))
      .sort((a, b) => a.timestamp - b.timestamp);

    const refPrice =
      saved.referencePriceUsd ??
      (candles.length ? candles[candles.length - 1].close : 0);
    const paidPrice =
      paid && paid > 0
        ? paid
        : saved.paidPriceUsd ??
          (refPrice > 0
            ? saved.side === "sell"
              ? refPrice * (1 - saved.bps / 10_000)
              : refPrice * (1 + saved.bps / 10_000)
            : 0);

    const gradedSaved: GradeFillResult = {
      ok: true,
      grade: saved.grade as GradeFillResult["grade"],
      bps: saved.bps,
      reference: refPrice > 0 ? refPrice : undefined,
      source: saved.referenceSource === "peer_trades_same_second" ? "peer_trades_same_second" : "previous_1s_candle",
      peerTrades: saved.peerTrades,
    };

    return {
      found: true,
      pool,
      sig,
      symbol: saved.symbol,
      fill: {
        tx_hash: sig,
        block_timestamp: saved.gradedAt,
        kind: saved.side,
        price_from_in_usd: saved.side === "sell" ? paidPrice : undefined,
        price_to_in_usd: saved.side === "buy" ? paidPrice : undefined,
        volume_in_usd: saved.volumeUsd ?? 0,
        from_token_symbol: saved.side === "sell" ? saved.symbol : undefined,
        to_token_symbol: saved.side === "buy" ? saved.symbol : undefined,
      },
      graded: gradedSaved,
      candleResolution: ohlcvRes.data.resolution,
      candleDisclaimer:
        "Restored from the persisted mainnet fill ledger with CoinGecko OHLCV context after the live pool trade stream rolled past this timestamp.",
      peerPrices: [],
      candles,
      txUrl: sanitizeHttpsUrl(`${txBase}/${encodeURIComponent(sig)}`),
      poolUrl: sanitizeHttpsUrl(`${poolBase}/solana/pools/${encodeURIComponent(pool)}`),
      fetchedAt: saved.gradedAt,
      attribution: "Data by CoinGecko API",
    };
  }

  const ts = Date.parse(String(fill.block_timestamp ?? fill.timestamp ?? ""));
  const peers = Number.isFinite(ts) ? tradesInSecond(trades, ts, sig) : [];
  const fillSec = Number.isFinite(ts) ? Math.floor(ts / 1000) : Math.floor(Date.now() / 1000);

  const ohlcvRes = await serverCache.getOrFetch(
    `grade:ohlcv:${pool}:${fillSec}`,
    cfg.GRADE_CACHE_TTL_MS,
    async () => {
      const secPath = `/onchain/networks/solana/pools/${encodeURIComponent(pool)}/ohlcv/second?aggregate=1&before_timestamp=${fillSec + 3}&limit=10&currency=usd`;
      const sec = await fetchCgJson<{
        data?: { attributes?: { ohlcv_list?: Array<[number, number, number, number, number, number]> } };
      }>(secPath);
      const secList = sec.data?.data?.attributes?.ohlcv_list ?? [];
      if (secList.length > 0) {
        return { resolution: "second" as const, list: secList };
      }
      const minPath = `/onchain/networks/solana/pools/${encodeURIComponent(pool)}/ohlcv/minute?aggregate=1&before_timestamp=${fillSec + 60}&limit=10&currency=usd`;
      const min = await fetchCgJson<{
        data?: { attributes?: { ohlcv_list?: Array<[number, number, number, number, number, number]> } };
      }>(minPath);
      const minList = min.data?.data?.attributes?.ohlcv_list ?? [];
      if (minList.length > 0) {
        return { resolution: "minute" as const, list: minList };
      }
      return { resolution: "none" as const, list: [] as Array<[number, number, number, number, number, number]> };
    },
    { allowStaleOnError: true }
  );

  const candles = ohlcvRes.data.list
    .map((c) => ({
      timestamp: Number(c[0]) * 1000,
      open: Number(c[1]),
      high: Number(c[2]),
      low: Number(c[3]),
      close: Number(c[4]),
      volumeUsd: Number(c[5]),
      containsFill:
        ohlcvRes.data.resolution === "second"
          ? Number(c[0]) === fillSec
          : Math.abs(Number(c[0]) - fillSec) < 60,
    }))
    .sort((a, b) => a.timestamp - b.timestamp);

  const strictPrior = candles.filter((c) => Math.floor(c.timestamp / 1000) < fillSec);
  const previousCandle = strictPrior.length
    ? { close: strictPrior[strictPrior.length - 1].close }
    : candles.length
    ? { close: candles[0].close }
    : null;

  const paidPriceUsd =
    paid && paid > 0
      ? paid
      : Number(
          fill.kind === "sell"
            ? fill.price_from_in_usd ?? fill.price_to_in_usd ?? fill.price_usd ?? 0
            : fill.price_to_in_usd ?? fill.price_from_in_usd ?? fill.price_usd ?? 0
        );

  const graded = gradeFill({
    paidPriceUsd,
    side: fill.kind === "sell" ? "sell" : "buy",
    sameSecond: peers,
    previousCandle,
  });

  // Name the token the trader actually acted on. A sell's story is the token that left the wallet,
  // a buy's is the token that arrived. Reading "to" first labelled every sell with the quote asset.
  const fromSymbol = typeof fill.from_token_symbol === "string" ? fill.from_token_symbol : "";
  const toSymbol = typeof fill.to_token_symbol === "string" ? fill.to_token_symbol : "";
  const symbol =
    (fill.kind === "sell" ? fromSymbol || toSymbol : toSymbol || fromSymbol) ||
    (await poolBaseSymbol(pool));

  return {
    found: true,
    pool,
    sig,
    symbol,
    fill,
    graded,
    candleResolution: ohlcvRes.data.resolution,
    candleDisclaimer:
      ohlcvRes.data.resolution === "second"
        ? "1-second candles shown for pool context; grading prioritizes peer trades in the same second or the prior closed 1s candle so your fill never flatters its own benchmark."
        : ohlcvRes.data.resolution === "minute"
        ? "1-second history was empty for this timestamp, so minute candles are shown as fallback."
        : "No candle bars returned; grading relied on same-second peer feed.",
    peerPrices: peers,
    candles,
    txUrl: sanitizeHttpsUrl(`${txBase}/${encodeURIComponent(sig)}`),
    poolUrl: sanitizeHttpsUrl(`${poolBase}/solana/pools/${encodeURIComponent(pool)}`),
    fetchedAt: new Date().toISOString(),
    attribution: "Data by CoinGecko API",
  };
}

export async function getMethodologyData() {
  const cfg = getConfig();
  const study = getStudyOverview();

  const keyBudget = await serverCache.getOrFetch(
    "cg:key:budget",
    300_000,
    async () => {
      const r = await fetchCgJson<{
        plan?: string;
        rate_limit_request_per_minute?: number;
        monthly_call_credit?: number;
        current_total_monthly_calls?: number;
        current_remaining_monthly_calls?: number;
      }>("/key");
      if (!r.ok || !r.data) {
        return {
          available: false,
          plan: "Analyst",
          rpmLimit: 500,
          monthlyCredits: 500_000,
          creditsUsed: null as number | null,
          creditsRemaining: null as number | null,
          utilizationPct: null as number | null,
        };
      }
      const total = Number(r.data.monthly_call_credit ?? 500_000);
      const rawPlan = typeof r.data.plan === "string" ? r.data.plan.trim() : "";
      const planLabel = !rawPlan || rawPlan.toLowerCase() === "other" ? "Analyst" : rawPlan;
      return {
        available: true,
        plan: planLabel,
        rpmLimit: Number(r.data.rate_limit_request_per_minute ?? 500),
        monthlyCredits: total,
        creditsUsed: null as number | null,
        creditsRemaining: null as number | null,
        utilizationPct: null as number | null,
      };
    },
    { allowStaleOnError: true }
  );

  return {
    attribution: "Data by CoinGecko API",
    attributionUrl: cfg.COINGECKO_ATTRIBUTION_URL,
    gateRules: [
      {
        id: "mint_authority",
        label: "Mint authority revoked",
        limit: "Revoked (no)",
        sourceField: "mint_authority",
        endpoint: "/onchain/networks/solana/tokens/{token}/info",
      },
      {
        id: "freeze_authority",
        label: "Freeze authority revoked",
        limit: "Revoked (no)",
        sourceField: "freeze_authority",
        endpoint: "/onchain/networks/solana/tokens/{token}/info",
      },
      {
        id: "top10",
        label: "Top 10 holder concentration",
        limit: `<= ${cfg.MAX_TOP10_PCT}%`,
        sourceField: "holders.distribution_percentage.top_10",
        endpoint: "/onchain/networks/solana/tokens/{token}/info",
      },
      {
        id: "dev_holding",
        label: "Developer holding share",
        limit: `<= ${cfg.MAX_DEV_PCT}%`,
        sourceField: "developer_holding_percentage",
        endpoint: "/onchain/networks/solana/tokens/{token}/info",
      },
      {
        id: "pool_age",
        label: "Pool age floor",
        limit: `>= ${cfg.MIN_POOL_AGE_MIN} min`,
        sourceField: "pool_created_at",
        endpoint: "/onchain/networks/solana/tokens/{token}/pools",
      },
      {
        id: "liquidity",
        label: "Pool liquidity floor",
        limit: `>= $${cfg.MIN_LIQUIDITY_USD.toLocaleString("en-US")}`,
        sourceField: "reserve_in_usd",
        endpoint: "/onchain/networks/solana/tokens/{token}/pools",
      },
      {
        id: "size_vs_depth",
        label: "Order size vs pool depth",
        limit: `> $0 and <= ${cfg.MAX_ORDER_DEPTH_PCT}% of reserve`,
        sourceField: "reserve_in_usd",
        endpoint: "/onchain/networks/solana/tokens/{token}/pools",
      },
    ],
    gradeBands: [
      { grade: "A", threshold: "<= 25 bps", meaning: "Execution landed tight against peer fills." },
      { grade: "B", threshold: "26 to 75 bps", meaning: "Normal slippage for volatile Solana pools." },
      { grade: "C", threshold: "76 to 150 bps", meaning: "Elevated impact or quote drift vs peers." },
      { grade: "D", threshold: "> 150 bps", meaning: "Overpaid relative to the active second." },
    ],
    botFilter: {
      pnlCeilingUsd: cfg.BOT_PNL_CEILING_USD,
      balanceCeiling: cfg.BOT_BALANCE_CEILING,
      tradeCeiling: cfg.BOT_TRADE_CEILING,
      defaults: BOT_DEFAULTS,
      flaggedRowsInStudy: study.counts.flaggedBotRows,
    },
    budget: {
      ...keyBudget.data,
      serverRpmCeiling: cfg.UPSTREAM_RPM_CEILING,
      gateCacheTtlSec: Math.round(cfg.GATE_CACHE_TTL_MS / 1000),
      gradeCacheTtlHours: Math.round(cfg.GRADE_CACHE_TTL_MS / 3_600_000),
      checkedAt: keyBudget.cache.updatedAt,
    },
    studyCounts: study.counts,
  };
}
