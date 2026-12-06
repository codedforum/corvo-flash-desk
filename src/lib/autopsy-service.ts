import "server-only";
import { serverCache, CacheMetadata } from "./cache";
import { UpstreamApiError } from "./coingecko";
import { getConfig } from "./config";
import { sanitizeHttpsUrl } from "./schemas";
import {
  AutopsyCandle,
  AutopsyDetailData,
  AutopsyEarlyExit,
  AutopsyTokenSummary,
} from "./study-schemas";
import { getStudyIndexForAutopsy } from "./study-service";

interface OnchainPoolResource {
  id: string;
  attributes?: {
    address?: string;
    name?: string;
    pool_created_at?: string | null;
    base_token_price_usd?: string | null;
    fdv_usd?: string | null;
    reserve_in_usd?: string | null;
    volume_usd?: { h24?: string | null };
    price_change_percentage?: { h24?: string | null };
    transactions?: { h24?: { buys?: number; sells?: number } };
  };
}

interface OnchainMultiPoolResponse {
  data?: OnchainPoolResource[];
}

interface OnchainSinglePoolResponse {
  data?: OnchainPoolResource;
}

interface OnchainOhlcvResponse {
  data?: {
    attributes?: {
      ohlcv_list?: Array<[number, number, number, number, number, number]>;
    };
  };
}

interface OnchainTradeResource {
  attributes?: {
    block_timestamp?: string;
    tx_hash?: string;
    tx_from_address?: string;
    kind?: string;
    price_from_in_usd?: string;
    price_to_in_usd?: string;
    volume_in_usd?: string;
  };
}

interface OnchainTradesResponse {
  data?: OnchainTradeResource[];
}

function toFinite(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function toNullableFinite(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

async function fetchCgOnchain<T>(pathAndQuery: string): Promise<{ status: number; data: T | null }> {
  const cfg = getConfig();
  const base = cfg.CG_BASE.replace(/\/+$/, "");
  const url = `${base}${pathAndQuery}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.UPSTREAM_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        [cfg.CG_HEADER]: cfg.CG_API_KEY,
      },
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      return { status: response.status, data: null };
    }

    const json = (await response.json()) as T;
    return { status: response.status, data: json };
  } catch {
    return { status: 502, data: null };
  } finally {
    clearTimeout(timer);
  }
}

const STABLE_AUTOPSY_SYMBOLS = new Set([
  "CASH",
  "USDC",
  "USDT",
  "PYUSD",
  "EURC",
  "USDS",
  "FDUSD",
  "DAI",
]);

function classifyDeadStatus(
  reserveUsd: number,
  priceChange24hPct: number | null,
  volume24hUsd: number,
  symbol: string,
  liveFound: boolean
): AutopsyTokenSummary["deadStatus"] {
  const isStable = STABLE_AUTOPSY_SYMBOLS.has(symbol.trim().toUpperCase());
  if (isStable || !liveFound) {
    return volume24hUsd >= 5_000 ? "ACTIVE" : "THIN";
  }
  if (reserveUsd < 100 && volume24hUsd < 5_000) return "DRAINED";
  if (reserveUsd < 3_000 || (priceChange24hPct !== null && priceChange24hPct <= -75)) {
    return "COLLAPSED";
  }
  if (reserveUsd < 20_000 || (priceChange24hPct !== null && priceChange24hPct <= -40)) {
    return "THIN";
  }
  return "ACTIVE";
}

export async function listAutopsyTokens(forceRefresh = false): Promise<{
  generated: string;
  attribution: string;
  tokens: AutopsyTokenSummary[];
  counts: {
    total: number;
    drained: number;
    collapsed: number;
    thin: number;
    active: number;
  };
  cache: CacheMetadata;
}> {
  const cfg = getConfig();
  const study = getStudyIndexForAutopsy();

  const result = await serverCache.getOrFetch(
    "autopsy:pools:multi:v1",
    cfg.AUTOPSY_CACHE_TTL_MS,
    async () => {
      const pools = study.tokensWithData.map((t) => t.pool);
      const poolMetrics = new Map<string, OnchainPoolResource>();

      for (let i = 0; i < pools.length; i += 30) {
        const chunk = pools.slice(i, i + 30);
        const res = await fetchCgOnchain<OnchainMultiPoolResponse>(
          `/onchain/networks/solana/pools/multi/${chunk.map(encodeURIComponent).join(",")}`
        );
        for (const item of res.data?.data ?? []) {
          const addr = item.attributes?.address ?? item.id.split("_").pop() ?? "";
          if (addr) {
            poolMetrics.set(addr, item);
          }
        }
      }

      const rankOrder: Record<AutopsyTokenSummary["deadStatus"], number> = {
        DRAINED: 0,
        COLLAPSED: 1,
        THIN: 2,
        ACTIVE: 3,
      };

      const summaries: AutopsyTokenSummary[] = study.tokensWithData
        .map((t) => {
          const live = poolMetrics.get(t.pool)?.attributes;
          const liveFound = Boolean(live);
          const reserveUsd = toFinite(live?.reserve_in_usd);
          const fdvUsd = toNullableFinite(live?.fdv_usd);
          const volume24hUsd = toFinite(live?.volume_usd?.h24);
          const priceUsd = toFinite(live?.base_token_price_usd);
          const priceChange24hPct = toNullableFinite(live?.price_change_percentage?.h24);
          const txns24hBuys = Number(live?.transactions?.h24?.buys ?? 0);
          const txns24hSells = Number(live?.transactions?.h24?.sells ?? 0);
          const deadStatus = classifyDeadStatus(
            reserveUsd,
            priceChange24hPct,
            volume24hUsd,
            t.symbol,
            liveFound
          );

          return {
            token: t.token,
            symbol: t.symbol,
            pool: t.pool,
            cohort: t.cohort ?? "C",
            created: t.created,
            reserveUsd,
            fdvUsd,
            volume24hUsd,
            priceUsd,
            priceChange24hPct,
            txns24hBuys,
            txns24hSells,
            totalProfitUsd: t.totalProfit,
            top1Share: t.top1Share,
            top5Share: t.top5Share,
            winners: t.winners,
            flaggedRows: t.flaggedRows,
            deadStatus,
            poolUrl: t.poolUrl,
            sourceEndpoint: `/onchain/networks/solana/pools/${encodeURIComponent(t.pool)}`,
          };
        })
        .sort((a, b) => {
          const aNamed = a.symbol && a.symbol.trim().toUpperCase() !== "N/A" ? 0 : 1;
          const bNamed = b.symbol && b.symbol.trim().toUpperCase() !== "N/A" ? 0 : 1;
          if (aNamed !== bNamed) {
            return aNamed - bNamed;
          }
          if (rankOrder[a.deadStatus] !== rankOrder[b.deadStatus]) {
            return rankOrder[a.deadStatus] - rankOrder[b.deadStatus];
          }
          if (a.reserveUsd !== b.reserveUsd) {
            return a.reserveUsd - b.reserveUsd;
          }
          return (a.priceChange24hPct ?? 0) - (b.priceChange24hPct ?? 0);
        });

      return summaries;
    },
    { forceRefresh }
  );

  const tokens = result.data;
  return {
    generated: study.generated,
    attribution: "Data by CoinGecko API",
    tokens,
    counts: {
      total: tokens.length,
      drained: tokens.filter((t) => t.deadStatus === "DRAINED").length,
      collapsed: tokens.filter((t) => t.deadStatus === "COLLAPSED").length,
      thin: tokens.filter((t) => t.deadStatus === "THIN").length,
      active: tokens.filter((t) => t.deadStatus === "ACTIVE").length,
    },
    cache: result.cache,
  };
}

function formatDurationMinutes(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes < 0) return "--";
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hrs < 24) return `${hrs}h ${mins}m`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h`;
}

export async function getAutopsyDetail(
  poolAddress: string,
  forceRefresh = false
): Promise<{ data: AutopsyDetailData; cache: CacheMetadata }> {
  const cfg = getConfig();
  const study = getStudyIndexForAutopsy();
  const tokenMeta = study.tokensWithData.find((t) => t.pool === poolAddress);

  if (!tokenMeta) {
    throw new UpstreamApiError("autopsy", 404, "Pool not found in study cohort");
  }

  return serverCache.getOrFetch(
    `autopsy:detail:${poolAddress}`,
    cfg.AUTOPSY_CACHE_TTL_MS,
    async () => {
      const poolEndpoint = `/onchain/networks/solana/pools/${encodeURIComponent(poolAddress)}`;
      const ohlcv5mEndpoint = `/onchain/networks/solana/pools/${encodeURIComponent(
        poolAddress
      )}/ohlcv/minute?aggregate=5&limit=100`;
      const ohlcv1hEndpoint = `/onchain/networks/solana/pools/${encodeURIComponent(
        poolAddress
      )}/ohlcv/hour?aggregate=1&limit=100`;
      const tradesEndpoint = `/onchain/networks/solana/pools/${encodeURIComponent(
        poolAddress
      )}/trades`;

      const [poolRes, ohlcv5mRes, tradesRes] = await Promise.all([
        fetchCgOnchain<OnchainSinglePoolResponse>(poolEndpoint),
        fetchCgOnchain<OnchainOhlcvResponse>(ohlcv5mEndpoint),
        fetchCgOnchain<OnchainTradesResponse>(tradesEndpoint),
      ]);

      let activeOhlcvEndpoint = ohlcv5mEndpoint;
      let activeOhlcvStatus = ohlcv5mRes.status;
      let rawList = ohlcv5mRes.data?.data?.attributes?.ohlcv_list ?? [];

      if (rawList.length < 4) {
        const ohlcv1hRes = await fetchCgOnchain<OnchainOhlcvResponse>(ohlcv1hEndpoint);
        const hourList = ohlcv1hRes.data?.data?.attributes?.ohlcv_list ?? [];
        if (hourList.length > rawList.length) {
          rawList = hourList;
          activeOhlcvEndpoint = ohlcv1hEndpoint;
          activeOhlcvStatus = ohlcv1hRes.status;
        }
      }

      const timelineCandles: AutopsyCandle[] = rawList
        .map((c) => ({
          timestamp: Number(c[0]) * 1000,
          open: Number(c[1]),
          high: Number(c[2]),
          low: Number(c[3]),
          close: Number(c[4]),
          volumeUsd: Number(c[5]),
        }))
        .filter((c) => Number.isFinite(c.timestamp) && Number.isFinite(c.close))
        .sort((a, b) => a.timestamp - b.timestamp);

      const live = poolRes.data?.data?.attributes;
      const reserveUsd = toFinite(live?.reserve_in_usd);
      const fdvUsd = toNullableFinite(live?.fdv_usd);
      const volume24hUsd = toFinite(live?.volume_usd?.h24);
      const currentPriceUsd =
        toFinite(live?.base_token_price_usd) ||
        timelineCandles[timelineCandles.length - 1]?.close ||
        0;
      const priceChange24hPct = toNullableFinite(live?.price_change_percentage?.h24);
      const deadStatus = classifyDeadStatus(
        reserveUsd,
        priceChange24hPct,
        volume24hUsd,
        tokenMeta.symbol,
        Boolean(live)
      );

      const summary: AutopsyTokenSummary = {
        token: tokenMeta.token,
        symbol: tokenMeta.symbol,
        pool: tokenMeta.pool,
        cohort: tokenMeta.cohort ?? "C",
        created: tokenMeta.created,
        reserveUsd,
        fdvUsd,
        volume24hUsd,
        priceUsd: currentPriceUsd,
        priceChange24hPct,
        txns24hBuys: Number(live?.transactions?.h24?.buys ?? 0),
        txns24hSells: Number(live?.transactions?.h24?.sells ?? 0),
        totalProfitUsd: tokenMeta.totalProfit,
        top1Share: tokenMeta.top1Share,
        top5Share: tokenMeta.top5Share,
        winners: tokenMeta.winners,
        flaggedRows: tokenMeta.flaggedRows,
        deadStatus,
        poolUrl: tokenMeta.poolUrl,
        sourceEndpoint: poolEndpoint,
      };

      let peakCandle: AutopsyCandle | null = null;
      let peakVolCandle: AutopsyCandle | null = null;
      for (const c of timelineCandles) {
        if (!peakCandle || c.high > peakCandle.high) {
          peakCandle = c;
        }
        if (!peakVolCandle || c.volumeUsd > peakVolCandle.volumeUsd) {
          peakVolCandle = c;
        }
      }

      const peakPriceUsd = peakCandle?.high ?? currentPriceUsd;
      const peakPriceAt = peakCandle ? new Date(peakCandle.timestamp).toISOString() : null;
      const drawdownFromPeakPct =
        peakPriceUsd > 0 ? ((currentPriceUsd - peakPriceUsd) / peakPriceUsd) * 100 : null;

      const priceRatio =
        currentPriceUsd > 0 && peakPriceUsd > currentPriceUsd
          ? peakPriceUsd / currentPriceUsd
          : 1;
      const liquidityPeakEstUsd =
        reserveUsd > 1
          ? Math.max(reserveUsd, reserveUsd * Math.sqrt(Math.min(priceRatio, 10_000)))
          : Math.max(reserveUsd, (peakVolCandle?.volumeUsd ?? 0) * 0.25, tokenMeta.totalProfit * 0.5);

      const reserveDrainPct =
        liquidityPeakEstUsd > 0
          ? ((reserveUsd - liquidityPeakEstUsd) / liquidityPeakEstUsd) * 100
          : null;

      const createdMs = Date.parse(tokenMeta.created);
      let diedCandle: AutopsyCandle | null = null;
      if (peakCandle) {
        const postPeak = timelineCandles.filter((c) => c.timestamp >= peakCandle!.timestamp);
        diedCandle =
          postPeak.find((c) => c.close <= peakCandle!.high * 0.15) ??
          (deadStatus === "DRAINED" || deadStatus === "COLLAPSED"
            ? postPeak[postPeak.length - 1] ?? null
            : null);
      }

      const whenItDied = diedCandle ? new Date(diedCandle.timestamp).toISOString() : null;
      const lifespanMinutes =
        diedCandle && Number.isFinite(createdMs)
          ? Math.max(0, (diedCandle.timestamp - createdMs) / 60_000)
          : null;

      const rawTrades = tradesRes.data?.data ?? [];
      const cohortRows = study.rowsByPool.get(poolAddress) ?? [];
      const cohortByAddress = new Map(cohortRows.map((r) => [r.address, r]));

      const sellTrades = rawTrades
        .filter((tr) => tr.attributes?.kind === "sell" && tr.attributes?.block_timestamp)
        .map((tr) => {
          const a = tr.attributes!;
          const seller = a.tx_from_address ?? "";
          const ts = a.block_timestamp!;
          const vol = toFinite(a.volume_in_usd);
          const price = toFinite(a.price_from_in_usd);
          const txHash = a.tx_hash ?? "";
          return { seller, ts, vol, price, txHash };
        })
        .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));

      const meaningfulSells = sellTrades.filter((s) => s.vol >= 1);
      const firstSell = meaningfulSells[0] ?? sellTrades[0] ?? null;
      const txBase = cfg.SOLANA_EXPLORER_TX_BASE.replace(/\/+$/, "");
      const accountBase = cfg.SOLANA_EXPLORER_ACCOUNT_BASE.replace(/\/+$/, "");

      const firstExit: AutopsyEarlyExit | null = firstSell
        ? (() => {
            const matched = cohortByAddress.get(firstSell.seller);
            const mins = Number.isFinite(createdMs)
              ? Math.max(0, (Date.parse(firstSell.ts) - createdMs) / 60_000)
              : null;
            return {
              txHash: firstSell.txHash,
              txUrl: firstSell.txHash
                ? sanitizeHttpsUrl(`${txBase}/${encodeURIComponent(firstSell.txHash)}`)
                : null,
              timestamp: firstSell.ts,
              minutesSinceLaunch: mins,
              sellerAddress: firstSell.seller,
              sellerUrl: firstSell.seller
                ? sanitizeHttpsUrl(`${accountBase}/${encodeURIComponent(firstSell.seller)}`)
                : null,
              volumeUsd: firstSell.vol,
              priceUsd: firstSell.price,
              matchedCohortTrader: Boolean(matched),
              cohortRealizedPnl: matched ? matched.realized : null,
              cohortBotFlag: matched ? matched.bot : false,
              cohortBotReasons: matched ? matched.botReasons : [],
            };
          })()
        : null;

      const earliestSellBySeller = new Map<
        string,
        { ts: string; vol: number; txHash: string }
      >();
      for (const s of sellTrades) {
        if (!s.seller || earliestSellBySeller.has(s.seller)) continue;
        earliestSellBySeller.set(s.seller, { ts: s.ts, vol: s.vol, txHash: s.txHash });
      }

      const whoLeftFirst = [...cohortRows]
        .map((r) => {
          const observed = earliestSellBySeller.get(r.address);
          return {
            address: r.address,
            walletUrl: r.walletUrl,
            realizedPnl: r.realized,
            unrealizedPnl: r.unrealized,
            buys: r.buys,
            sells: r.sells,
            remainingBalance: r.balance,
            fullExit: r.balance <= 0.0001 && r.sells > 0,
            bot: r.bot,
            botReasons: r.botReasons,
            earliestObservedSellAt: observed?.ts ?? null,
            earliestObservedSellUsd: observed?.vol ?? null,
            earliestSellTxUrl: observed?.txHash
              ? sanitizeHttpsUrl(`${txBase}/${encodeURIComponent(observed.txHash)}`)
              : null,
          };
        })
        .sort((a, b) => {
          if (a.earliestObservedSellAt && b.earliestObservedSellAt) {
            return Date.parse(a.earliestObservedSellAt) - Date.parse(b.earliestObservedSellAt);
          }
          if (a.earliestObservedSellAt) return -1;
          if (b.earliestObservedSellAt) return 1;
          return b.realizedPnl - a.realizedPnl;
        });

      const causeLabel =
        deadStatus === "DRAINED"
          ? "Liquidity Drained (< $100 reserve remaining)"
          : deadStatus === "COLLAPSED"
          ? "Post-Peak Collapse (>75% drawdown or < $3K LP)"
          : deadStatus === "THIN"
          ? "Thin Liquidity Bleed"
          : "Active Pool";

      const timelineEvents: AutopsyDetailData["timelineEvents"] = [
        {
          secondMark: 0,
          phase: "LAUNCH",
          title: `${tokenMeta.symbol} Pool Created`,
          detail: `Cohort ${tokenMeta.cohort ?? "C"} launch with ${tokenMeta.winners} tracked winning wallets.`,
          timestamp: tokenMeta.created,
        },
        {
          secondMark: 7,
          phase: "PEAK",
          title: "Observed Price & Liquidity Peak",
          detail: `Peak price $${peakPriceUsd.toPrecision(4)}, est. peak LP ~$${Math.round(
            liquidityPeakEstUsd
          ).toLocaleString("en-US")}.`,
          timestamp: peakPriceAt,
        },
        {
          secondMark: 14,
          phase: "FIRST_EXIT",
          title: firstExit ? "First Observed Exit Sell" : "Top Trader Extraction",
          detail: firstExit
            ? `${firstExit.sellerAddress.slice(0, 6)}... sold $${firstExit.volumeUsd.toFixed(
                0
              )} (${formatDurationMinutes(firstExit.minutesSinceLaunch)} post-launch).`
            : `Top 1 wallet captured ${(tokenMeta.top1Share * 100).toFixed(0)}% of realized profit.`,
          timestamp: firstExit?.timestamp ?? null,
        },
        {
          secondMark: 22,
          phase: "COLLAPSE",
          title: whenItDied ? "Drawdown Threshold Crossed" : "Reserve Compression",
          detail: whenItDied
            ? `Dropped ${Math.abs(drawdownFromPeakPct ?? 0).toFixed(1)}% from peak within ${formatDurationMinutes(
                lifespanMinutes
              )}.`
            : `Top 5 wallets took ${(tokenMeta.top5Share * 100).toFixed(0)}% of tracked profit.`,
          timestamp: whenItDied,
        },
        {
          secondMark: 30,
          phase: "FLATLINE",
          title: causeLabel,
          detail: `Current reserve $${reserveUsd.toFixed(reserveUsd < 1 ? 6 : 2)}, 24h vol $${Math.round(
            volume24hUsd
          ).toLocaleString("en-US")}.`,
          timestamp: new Date().toISOString(),
        },
      ];

      return {
        generated: study.generated,
        attribution: "Data by CoinGecko API",
        token: summary,
        vitals: {
          liquidityPeakEstUsd,
          currentReserveUsd: reserveUsd,
          reserveDrainPct,
          peakPriceUsd,
          peakPriceAt,
          currentPriceUsd,
          drawdownFromPeakPct,
          whenItDied,
          lifespanMinutes,
          causeLabel,
        },
        firstExit,
        whoLeftFirst,
        timelineCandles,
        timelineEvents,
        sourceRequests: [
          {
            label: "Pool Reserve & Price",
            endpoint: poolEndpoint,
            status: poolRes.status,
          },
          {
            label: "Pool OHLCV Candles",
            endpoint: activeOhlcvEndpoint,
            status: activeOhlcvStatus,
          },
          {
            label: "Pool Trades Stream",
            endpoint: tradesEndpoint,
            status: tradesRes.status,
          },
          {
            label: "Cohort Top Traders (study.json)",
            endpoint: tokenMeta.sourceEndpoint,
            status: tokenMeta.status,
          },
        ],
      };
    },
    { forceRefresh }
  );
}
