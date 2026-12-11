import "server-only";
import fs from "node:fs";
import path from "node:path";
import { getConfig } from "./config";
import { sanitizeHttpsUrl } from "./schemas";
import { getSolanaAccountBalance } from "./solana-rpc";

function decodeSymbol(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'");
}
import {
  BotConfigThresholds,
  BotFlagReason,
  CohortId,
  CohortSummary,
  MatrixFilter,
  MatrixWalletRow,
  StudyMatrixData,
  StudyOverviewData,
  StudyTokenItem,
  StudyTraderRow,
  WalletCohortSample,
  WalletRankData,
  WalletRankDistributionBin,
} from "./study-schemas";

interface RawStudyToken {
  token: string;
  symbol: string;
  pool: string;
  created: string;
  status?: number;
  traders: number;
  winners?: number;
  tracked?: number;
  totalProfit?: number;
  top1Share?: number;
  top5Share?: number;
}

interface RawStudyRow {
  token: string;
  symbol: string;
  address: string;
  realized: number;
  unrealized: number;
  buys: number;
  sells: number;
  balance: number;
  avgBuy: number;
  avgSell: number;
  bot?: boolean;
  win?: boolean;
}

interface RawStudyFile {
  generated: string;
  calls: number;
  tokens: RawStudyToken[];
  rows: RawStudyRow[];
}

interface ComputedStudyIndex {
  mtimeMs: number;
  cacheKey: string;
  generated: string;
  callsRecorded: number;
  thresholds: BotConfigThresholds;
  tokensWithData: StudyTokenItem[];
  tokensWithoutData: StudyTokenItem[];
  rows: StudyTraderRow[];
  wallets: MatrixWalletRow[];
  walletMap: Map<string, MatrixWalletRow>;
  tokenMap: Map<string, StudyTokenItem>;
  rowsByToken: Map<string, StudyTraderRow[]>;
  rowsByPool: Map<string, StudyTraderRow[]>;
  overview: StudyOverviewData;
  winningSortedByPnlAsc: number[];
  winningSortedByWinsAsc: number[];
}

const globalForStudy = globalThis as unknown as {
  __tailLedgerStudyIndex?: ComputedStudyIndex;
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function buildPoolUrl(poolBase: string, pool: string): string | null {
  return sanitizeHttpsUrl(`${poolBase.replace(/\/+$/, "")}/solana/pools/${encodeURIComponent(pool)}`);
}

function buildWalletUrl(accountBase: string, address: string): string | null {
  return sanitizeHttpsUrl(`${accountBase.replace(/\/+$/, "")}/${encodeURIComponent(address)}`);
}

function buildTopTradersEndpoint(token: string): string {
  return `/onchain/networks/solana/tokens/${encodeURIComponent(token)}/top_traders?sort=realized_pnl_usd_desc`;
}

function classifyBotReasons(row: RawStudyRow, thresholds: BotConfigThresholds): BotFlagReason[] {
  const reasons: BotFlagReason[] = [];
  if (Number(row.realized) > thresholds.pnlCeilingUsd) {
    reasons.push("PNL_CEILING");
  }
  if (Number(row.balance) > thresholds.balanceCeiling) {
    reasons.push("BALANCE_CEILING");
  }
  if (Number(row.buys) + Number(row.sells) > thresholds.tradeCeiling) {
    reasons.push("TRADE_CEILING");
  }
  return reasons;
}

function loadAndComputeStudyIndex(): ComputedStudyIndex {
  const cfg = getConfig();
  const dataPath = path.isAbsolute(cfg.STUDY_DATA_PATH)
    ? cfg.STUDY_DATA_PATH
    : path.resolve(process.cwd(), cfg.STUDY_DATA_PATH);

  if (!fs.existsSync(dataPath)) {
    throw new Error(`Study dataset not found at configured path (${cfg.STUDY_DATA_PATH})`);
  }

  const stat = fs.statSync(dataPath);
  const thresholds: BotConfigThresholds = {
    pnlCeilingUsd: cfg.BOT_PNL_CEILING_USD,
    balanceCeiling: cfg.BOT_BALANCE_CEILING,
    tradeCeiling: cfg.BOT_TRADE_CEILING,
  };
  const cacheKey = `${dataPath}:${stat.mtimeMs}:${thresholds.pnlCeilingUsd}:${thresholds.balanceCeiling}:${thresholds.tradeCeiling}`;

  if (globalForStudy.__tailLedgerStudyIndex?.cacheKey === cacheKey) {
    return globalForStudy.__tailLedgerStudyIndex;
  }

  const rawText = fs.readFileSync(dataPath, "utf8");
  const raw = JSON.parse(rawText) as RawStudyFile;

  const poolLinkBase = cfg.GECKOTERMINAL_POOL_LINK_BASE;
  const accountLinkBase = cfg.SOLANA_EXPLORER_ACCOUNT_BASE;

  const rawWithData = (raw.tokens ?? [])
    .filter((t) => Number(t.traders) > 0)
    .sort((a, b) => Date.parse(a.created) - Date.parse(b.created));

  const rawWithoutData = (raw.tokens ?? [])
    .filter((t) => Number(t.traders) <= 0)
    .sort((a, b) => Date.parse(a.created) - Date.parse(b.created));

  const n = rawWithData.length;
  const cutA = Math.floor(n / 3);
  const cutB = Math.floor((2 * n) / 3);

  const cohortByToken = new Map<string, CohortId>();
  const rawTokenById = new Map<string, RawStudyToken>();

  rawWithData.forEach((t, idx) => {
    const cohort: CohortId = idx < cutA ? "A" : idx < cutB ? "B" : "C";
    cohortByToken.set(t.token, cohort);
    rawTokenById.set(t.token, t);
  });

  const rows: StudyTraderRow[] = [];
  const rowsByToken = new Map<string, StudyTraderRow[]>();
  const rowsByPool = new Map<string, StudyTraderRow[]>();

  for (const r of raw.rows ?? []) {
    const tokenMeta = rawTokenById.get(r.token);
    const cohort = cohortByToken.get(r.token);
    if (!tokenMeta || !cohort) continue;

    const botReasons = classifyBotReasons(r, thresholds);
    const bot = botReasons.length > 0 || Boolean(r.bot);
    const realized = Number(r.realized ?? 0);
    const win = realized > 0;

    const normalized: StudyTraderRow = {
      token: r.token,
      symbol: decodeSymbol(r.symbol || tokenMeta.symbol),
      pool: tokenMeta.pool,
      cohort,
      created: tokenMeta.created,
      address: r.address,
      realized,
      unrealized: Number(r.unrealized ?? 0),
      buys: Number(r.buys ?? 0),
      sells: Number(r.sells ?? 0),
      balance: Number(r.balance ?? 0),
      avgBuy: Number(r.avgBuy ?? 0),
      avgSell: Number(r.avgSell ?? 0),
      bot,
      botReasons,
      win,
      sourceEndpoint: buildTopTradersEndpoint(r.token),
      poolUrl: buildPoolUrl(poolLinkBase, tokenMeta.pool),
      walletUrl: buildWalletUrl(accountLinkBase, r.address),
    };

    rows.push(normalized);

    const tList = rowsByToken.get(normalized.token) ?? [];
    tList.push(normalized);
    rowsByToken.set(normalized.token, tList);

    const pList = rowsByPool.get(normalized.pool) ?? [];
    pList.push(normalized);
    rowsByPool.set(normalized.pool, pList);
  }

  const tokensWithData: StudyTokenItem[] = rawWithData.map((t) => {
    const cohort = cohortByToken.get(t.token) ?? "C";
    const allRows = rowsByToken.get(t.token) ?? [];
    const cleanRows = allRows.filter((r) => !r.bot);
    const flaggedRows = allRows.length - cleanRows.length;

    const sortedClean = [...cleanRows].sort((a, b) => b.realized - a.realized);
    const totalProfit = sortedClean.reduce((sum, r) => sum + Math.max(0, r.realized), 0);
    const top1Profit = Math.max(0, sortedClean[0]?.realized ?? 0);
    const top5Profit = sortedClean
      .slice(0, 5)
      .reduce((sum, r) => sum + Math.max(0, r.realized), 0);
    const top10Profit = sortedClean
      .slice(0, 10)
      .reduce((sum, r) => sum + Math.max(0, r.realized), 0);

    return {
      token: t.token,
      symbol: decodeSymbol(t.symbol),
      pool: t.pool,
      created: t.created,
      cohort,
      status: Number(t.status ?? 200),
      traders: Number(t.traders ?? allRows.length),
      winners: cleanRows.filter((r) => r.win).length,
      tracked: cleanRows.length,
      flaggedRows,
      totalProfit,
      top1Share: totalProfit > 0 ? top1Profit / totalProfit : 0,
      top5Share: totalProfit > 0 ? top5Profit / totalProfit : 0,
      top10Share: totalProfit > 0 ? top10Profit / totalProfit : 0,
      poolUrl: buildPoolUrl(poolLinkBase, t.pool),
      sourceEndpoint: buildTopTradersEndpoint(t.token),
    };
  });

  const tokensWithoutData: StudyTokenItem[] = rawWithoutData.map((t) => ({
    token: t.token,
    symbol: t.symbol,
    pool: t.pool,
    created: t.created,
    cohort: null,
    status: Number(t.status ?? 404),
    traders: 0,
    winners: 0,
    tracked: 0,
    flaggedRows: 0,
    totalProfit: 0,
    top1Share: 0,
    top5Share: 0,
    top10Share: 0,
    poolUrl: buildPoolUrl(poolLinkBase, t.pool),
    sourceEndpoint: buildTopTradersEndpoint(t.token),
  }));

  const tokenMap = new Map<string, StudyTokenItem>();
  for (const t of [...tokensWithData, ...tokensWithoutData]) {
    tokenMap.set(t.token, t);
  }

  const walletAcc = new Map<
    string,
    {
      address: string;
      cleanTokensSet: Set<string>;
      cleanWins: number;
      totalAppearances: number;
      flaggedCount: number;
      botReasonsSet: Set<BotFlagReason>;
      cleanRealizedPnl: number;
      rawRealizedPnl: number;
      totalUnrealizedPnl: number;
      totalTrades: number;
      cohortsWonSet: Set<CohortId>;
      cells: MatrixWalletRow["cells"];
    }
  >();

  for (const r of rows) {
    const entry = walletAcc.get(r.address) ?? {
      address: r.address,
      cleanTokensSet: new Set<string>(),
      cleanWins: 0,
      totalAppearances: 0,
      flaggedCount: 0,
      botReasonsSet: new Set<BotFlagReason>(),
      cleanRealizedPnl: 0,
      rawRealizedPnl: 0,
      totalUnrealizedPnl: 0,
      totalTrades: 0,
      cohortsWonSet: new Set<CohortId>(),
      cells: {},
    };

    entry.totalAppearances += 1;
    entry.rawRealizedPnl += r.realized;
    entry.totalUnrealizedPnl += r.unrealized;
    entry.totalTrades += r.buys + r.sells;

    if (r.bot) {
      entry.flaggedCount += 1;
      for (const reason of r.botReasons) {
        entry.botReasonsSet.add(reason);
      }
    } else {
      entry.cleanTokensSet.add(r.token);
      entry.cleanRealizedPnl += r.realized;
      if (r.win) {
        entry.cleanWins += 1;
        entry.cohortsWonSet.add(r.cohort);
      }
    }

    entry.cells[r.token] = {
      token: r.token,
      symbol: decodeSymbol(r.symbol),
      cohort: r.cohort,
      realized: r.realized,
      unrealized: r.unrealized,
      buys: r.buys,
      sells: r.sells,
      balance: r.balance,
      win: r.win,
      bot: r.bot,
      botReasons: r.botReasons,
      sourceEndpoint: r.sourceEndpoint,
      poolUrl: r.poolUrl,
    };

    walletAcc.set(r.address, entry);
  }

  const wallets: MatrixWalletRow[] = Array.from(walletAcc.values())
    .map((w) => ({
      address: w.address,
      walletUrl: buildWalletUrl(accountLinkBase, w.address),
      cleanWins: w.cleanWins,
      cleanTokens: w.cleanTokensSet.size,
      totalAppearances: w.totalAppearances,
      flaggedCount: w.flaggedCount,
      botReasons: Array.from(w.botReasonsSet),
      cleanRealizedPnl: w.cleanRealizedPnl,
      rawRealizedPnl: w.rawRealizedPnl,
      totalUnrealizedPnl: w.totalUnrealizedPnl,
      totalTrades: w.totalTrades,
      repeat: w.cleanWins >= 2,
      cohortsWon: (["A", "B", "C"] as CohortId[]).filter((c) => w.cohortsWonSet.has(c)),
      cells: w.cells,
    }))
    .sort((a, b) => {
      if (b.cleanWins !== a.cleanWins) return b.cleanWins - a.cleanWins;
      if (b.cleanRealizedPnl !== a.cleanRealizedPnl) return b.cleanRealizedPnl - a.cleanRealizedPnl;
      return b.rawRealizedPnl - a.rawRealizedPnl;
    });

  const walletMap = new Map<string, MatrixWalletRow>();
  for (const w of wallets) {
    walletMap.set(w.address, w);
  }

  const cleanRows = rows.filter((r) => !r.bot);
  const cleanWalletsList = wallets.filter((w) => w.cleanTokens > 0);
  const winningWalletsList = cleanWalletsList.filter((w) => w.cleanWins >= 1);
  const repeatWinnersList = winningWalletsList.filter((w) => w.repeat);
  const oneHitWinnersList = winningWalletsList.filter((w) => w.cleanWins === 1);

  const cohortWinnersSets: Record<CohortId, Set<string>> = {
    A: new Set(),
    B: new Set(),
    C: new Set(),
  };
  for (const r of cleanRows) {
    if (r.win) {
      cohortWinnersSets[r.cohort].add(r.address);
    }
  }

  const aToBCount = Array.from(cohortWinnersSets.A).filter((addr) =>
    cohortWinnersSets.B.has(addr)
  ).length;
  const aToCCount = Array.from(cohortWinnersSets.A).filter((addr) =>
    cohortWinnersSets.C.has(addr)
  ).length;
  const bToCCount = Array.from(cohortWinnersSets.B).filter((addr) =>
    cohortWinnersSets.C.has(addr)
  ).length;
  const aToAnyNextCount = Array.from(cohortWinnersSets.A).filter(
    (addr) => cohortWinnersSets.B.has(addr) || cohortWinnersSets.C.has(addr)
  ).length;

  const repeatWinnerRate =
    winningWalletsList.length > 0 ? repeatWinnersList.length / winningWalletsList.length : 0;
  const oneHitShare =
    winningWalletsList.length > 0 ? oneHitWinnersList.length / winningWalletsList.length : 0;
  const baseWinnerRate =
    cleanWalletsList.length > 0 ? winningWalletsList.length / cleanWalletsList.length : 0;

  const cohortAToBRate =
    cohortWinnersSets.A.size > 0 ? aToBCount / cohortWinnersSets.A.size : 0;
  const cohortAToCRate =
    cohortWinnersSets.A.size > 0 ? aToCCount / cohortWinnersSets.A.size : 0;
  const cohortBToCRate =
    cohortWinnersSets.B.size > 0 ? bToCCount / cohortWinnersSets.B.size : 0;
  const cohortAToAnyNextRate =
    cohortWinnersSets.A.size > 0 ? aToAnyNextCount / cohortWinnersSets.A.size : 0;

  const cohortLabels: Record<CohortId, string> = {
    A: "Cohort A / Earliest Window",
    B: "Cohort B / Middle Window",
    C: "Cohort C / Latest Window",
  };

  const cohorts: CohortSummary[] = (["A", "B", "C"] as CohortId[]).map((cid) => {
    const cTokens = tokensWithData.filter((t) => t.cohort === cid);
    const cCleanRows = cleanRows.filter((r) => r.cohort === cid);
    const cFlaggedRows = rows.filter((r) => r.cohort === cid && r.bot).length;
    const cCleanWallets = new Set(cCleanRows.map((r) => r.address)).size;
    return {
      cohort: cid,
      label: cohortLabels[cid],
      tokenCount: cTokens.length,
      dateStart: cTokens[0]?.created ?? "",
      dateEnd: cTokens[cTokens.length - 1]?.created ?? "",
      cleanWallets: cCleanWallets,
      winners: cohortWinnersSets[cid].size,
      flaggedRows: cFlaggedRows,
      totalProfitUsd: cTokens.reduce((s, t) => s + t.totalProfit, 0),
      medianTop1Share: median(cTokens.map((t) => t.top1Share)),
      medianTop5Share: median(cTokens.map((t) => t.top5Share)),
    };
  });

  const verdict =
    repeatWinnerRate < 0.2
      ? `In this sample of ${raw.tokens.length} launches (top 10 traders per token), ${(repeatWinnerRate * 100).toFixed(1)}% won twice or more, while ${(oneHitShare * 100).toFixed(1)}% appeared once.`
      : `In this sample of ${raw.tokens.length} launches (top 10 traders per token), ${(repeatWinnerRate * 100).toFixed(1)}% repeated across launches, while ${(oneHitShare * 100).toFixed(1)}% appeared once.`;

  const repeatAvgPnlUsd =
    repeatWinnersList.length > 0
      ? repeatWinnersList.reduce((sum, w) => sum + w.cleanRealizedPnl, 0) /
        repeatWinnersList.length
      : 0;
  const oneHitAvgPnlUsd =
    oneHitWinnersList.length > 0
      ? oneHitWinnersList.reduce((sum, w) => sum + w.cleanRealizedPnl, 0) /
        oneHitWinnersList.length
      : 0;
  const repeatThreePlus = winningWalletsList.filter((w) => w.cleanWins >= 3).length;

  const flaggedRowsList = rows.filter((r) => r.bot);
  const byReason = { PNL_CEILING: 0, BALANCE_CEILING: 0, TRADE_CEILING: 0 };
  for (const r of flaggedRowsList) {
    for (const reason of r.botReasons) {
      byReason[reason] += 1;
    }
  }
  const cleanProfitUsd = cleanRows.reduce((sum, r) => sum + Math.max(0, r.realized), 0);
  const flaggedProfitUsd = flaggedRowsList.reduce((sum, r) => sum + Math.max(0, r.realized), 0);

  const concentrationBuckets = [
    {
      label: "< 25% Top-1",
      count: tokensWithData.filter((t) => t.top1Share < 0.25).length,
    },
    {
      label: "25% to 50%",
      count: tokensWithData.filter((t) => t.top1Share >= 0.25 && t.top1Share < 0.5).length,
    },
    {
      label: "50% to 75%",
      count: tokensWithData.filter((t) => t.top1Share >= 0.5 && t.top1Share < 0.75).length,
    },
    {
      label: "> 75% Top-1",
      count: tokensWithData.filter((t) => t.top1Share >= 0.75).length,
    },
  ];

  const topConcentratedTokens = tokensWithData
    .filter((t) => t.tracked >= 3 && t.totalProfit > 0)
    .slice()
    .sort((a, b) => b.top1Share - a.top1Share || b.totalProfit - a.totalProfit)
    .slice(0, 8);

  const healthiestTokens = tokensWithData
    .filter((t) => t.tracked >= 5 && t.totalProfit >= 1_000 && t.top1Share > 0)
    .slice()
    .sort((a, b) => a.top1Share - b.top1Share || b.totalProfit - a.totalProfit)
    .slice(0, 8);

  const overview: StudyOverviewData = {
    generated: raw.generated,
    callsRecorded: Number(raw.calls ?? 0),
    attribution: "Data by CoinGecko API",
    thresholds,
    headline: {
      question: "Do winners keep winning?",
      verdict,
      repeatWinnerRate,
      oneHitShare,
      baseWinnerRate,
      cohortAToBRate,
      cohortAToCRate,
      cohortBToCRate,
      cohortAToAnyNextRate,
      cohortAToBCount: aToBCount,
      cohortAToCCount: aToCCount,
      cohortBToCCount: bToCCount,
      cohortAToAnyNextCount: aToAnyNextCount,
      cohortAWinners: cohortWinnersSets.A.size,
      cohortBWinners: cohortWinnersSets.B.size,
      cohortCWinners: cohortWinnersSets.C.size,
    },
    counts: {
      totalTokensPolled: tokensWithData.length + tokensWithoutData.length,
      tokensWithTraderData: tokensWithData.length,
      tokensWithoutTraderData: tokensWithoutData.length,
      rawTraderRows: rows.length,
      cleanTraderRows: cleanRows.length,
      flaggedBotRows: rows.length - cleanRows.length,
      cleanWallets: cleanWalletsList.length,
      winningWallets: winningWalletsList.length,
      repeatWinners: repeatWinnersList.length,
      oneHitWinners: oneHitWinnersList.length,
    },
    concentration: {
      meanTop1Share: mean(tokensWithData.map((t) => t.top1Share)),
      medianTop1Share: median(tokensWithData.map((t) => t.top1Share)),
      meanTop5Share: mean(tokensWithData.map((t) => t.top5Share)),
      medianTop5Share: median(tokensWithData.map((t) => t.top5Share)),
      meanTop10Share: mean(tokensWithData.map((t) => t.top10Share)),
      medianTop10Share: median(tokensWithData.map((t) => t.top10Share)),
    },
    cohorts,
    tokensWithData,
    tokensWithoutData,
    sourceRequests: [
      {
        label: "Solana Pool Discovery",
        endpoint: "/onchain/networks/solana/pools?page={page}",
        count: Math.max(1, Number(raw.calls ?? 0) - (tokensWithData.length + tokensWithoutData.length)),
        description: "Discovers Solana pools and creation timestamps ordered into Cohorts A, B, and C.",
      },
      {
        label: "Token Top Traders",
        endpoint: "/onchain/networks/solana/tokens/{token}/top_traders?sort=realized_pnl_usd_desc",
        count: tokensWithData.length + tokensWithoutData.length,
        description: "Pulls realized PnL, unrealized PnL, buy/sell counts, and balances per token.",
      },
    ],
    analytics: {
      botDistortion: {
        flaggedRows: flaggedRowsList.length,
        cleanProfitUsd,
        flaggedProfitUsd,
        byReason,
      },
      walletDepth: {
        oneHitWinners: oneHitWinnersList.length,
        repeatTwoPlus: repeatWinnersList.length,
        repeatThreePlus,
        repeatSharePct: repeatWinnerRate * 100,
        repeatAvgPnlUsd,
        oneHitAvgPnlUsd,
      },
      concentrationBuckets,
      topConcentratedTokens,
      healthiestTokens,
    },
  };

  const winningSortedByPnlAsc = winningWalletsList
    .map((w) => w.cleanRealizedPnl)
    .sort((a, b) => a - b);
  const winningSortedByWinsAsc = winningWalletsList
    .map((w) => w.cleanWins)
    .sort((a, b) => a - b);

  const index: ComputedStudyIndex = {
    mtimeMs: stat.mtimeMs,
    cacheKey,
    generated: raw.generated,
    callsRecorded: Number(raw.calls ?? 0),
    thresholds,
    tokensWithData,
    tokensWithoutData,
    rows,
    wallets,
    walletMap,
    tokenMap,
    rowsByToken,
    rowsByPool,
    overview,
    winningSortedByPnlAsc,
    winningSortedByWinsAsc,
  };

  globalForStudy.__tailLedgerStudyIndex = index;
  return index;
}

export function getStudyOverview(): StudyOverviewData {
  return loadAndComputeStudyIndex().overview;
}

export function getStudyMatrix(options: {
  cohort: "all" | CohortId;
  filter: MatrixFilter;
  search: string;
  token: string;
  page: number;
  perPage: number;
  selectedWallet?: string;
}): StudyMatrixData {
  const idx = loadAndComputeStudyIndex();

  const cohortTokens =
    options.cohort === "all"
      ? idx.tokensWithData
      : idx.tokensWithData.filter((t) => t.cohort === options.cohort);

  const tokenFilter = options.token.trim();
  const visibleTokens = tokenFilter
    ? cohortTokens.filter(
        (t) =>
          t.token === tokenFilter ||
          t.pool === tokenFilter ||
          t.symbol.toLowerCase() === tokenFilter.toLowerCase()
      )
    : cohortTokens;

  const visibleTokenIds = new Set(visibleTokens.map((t) => t.token));
  const searchLower = options.search.trim().toLowerCase();

  const filteredWallets = idx.wallets.filter((w) => {
    const appearsInVisibleTokens = Object.keys(w.cells).some((tid) => visibleTokenIds.has(tid));
    if (!appearsInVisibleTokens) return false;

    if (options.filter === "repeat" && !w.repeat) return false;
    if (options.filter === "one_hit" && !(w.cleanWins === 1 && w.flaggedCount === 0)) return false;
    if (options.filter === "flagged" && w.flaggedCount === 0) return false;

    if (searchLower) {
      const addrMatch = w.address.toLowerCase().includes(searchLower);
      const tokenMatch = Object.values(w.cells).some(
        (cell) =>
          visibleTokenIds.has(cell.token) && cell.symbol.toLowerCase().includes(searchLower)
      );
      if (!addrMatch && !tokenMatch) return false;
    }

    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filteredWallets.length / options.perPage));
  const safePage = Math.min(options.page, totalPages);
  const start = (safePage - 1) * options.perPage;
  const pagedWallets = filteredWallets.slice(start, start + options.perPage);

  const selectedWalletDetail = options.selectedWallet
    ? idx.walletMap.get(options.selectedWallet) ?? null
    : pagedWallets[0] ?? null;

  return {
    generated: idx.generated,
    attribution: idx.overview.attribution,
    thresholds: idx.thresholds,
    filters: {
      cohort: options.cohort,
      filter: options.filter,
      search: options.search,
      token: options.token,
      page: safePage,
      perPage: options.perPage,
    },
    totals: {
      matchingWallets: filteredWallets.length,
      totalPages,
      repeatWallets: filteredWallets.filter((w) => w.repeat).length,
      oneHitWallets: filteredWallets.filter((w) => w.cleanWins === 1).length,
      flaggedWallets: filteredWallets.filter((w) => w.flaggedCount > 0).length,
    },
    tokens: visibleTokens,
    wallets: pagedWallets,
    selectedWalletDetail,
  };
}

function computePercentileRank(sortedAsc: number[], value: number): {
  percentile: number;
  rank: number;
} {
  const total = sortedAsc.length;
  if (total === 0) return { percentile: 0, rank: 1 };
  let lteCount = 0;
  let gtCount = 0;
  for (const v of sortedAsc) {
    if (v <= value) lteCount += 1;
    if (v > value) gtCount += 1;
  }
  return {
    percentile: (lteCount / total) * 100,
    rank: gtCount + 1,
  };
}

function buildPnlHistogram(
  sortedAsc: number[],
  targetPnl: number | null
): WalletRankDistributionBin[] {
  const ranges: Array<{ label: string; min: number; max: number }> = [
    { label: "< $100", min: 0, max: 100 },
    { label: "$100–$1K", min: 100, max: 1_000 },
    { label: "$1K–$10K", min: 1_000, max: 10_000 },
    { label: "$10K–$50K", min: 10_000, max: 50_000 },
    { label: "$50K–$200K", min: 50_000, max: 200_000 },
    { label: "$200K+", min: 200_000, max: Number.POSITIVE_INFINITY },
  ];

  return ranges.map((r) => {
    const count = sortedAsc.filter((v) => v >= r.min && v < r.max).length;
    const containsTarget =
      targetPnl !== null && targetPnl >= r.min && targetPnl < r.max;
    return {
      label: r.label,
      minPnl: r.min,
      maxPnl: Number.isFinite(r.max) ? r.max : 1_000_000,
      count,
      containsTarget,
    };
  });
}

export async function getWalletRank(address?: string): Promise<WalletRankData> {
  const idx = loadAndComputeStudyIndex();
  const cfg = getConfig();

  const sortedPnl = idx.winningSortedByPnlAsc;
  const medianWinnerPnl = median(sortedPnl);
  const p90Idx = Math.min(sortedPnl.length - 1, Math.floor(sortedPnl.length * 0.9));
  const p90WinnerPnl = sortedPnl[p90Idx] ?? 0;

  const topRepeatByWins = idx.wallets.find((w) => w.repeat && w.flaggedCount === 0);
  const topRepeatByPnl = [...idx.wallets]
    .filter((w) => w.repeat && w.flaggedCount === 0)
    .sort((a, b) => b.cleanRealizedPnl - a.cleanRealizedPnl)[0];
  const sampleOneHit = idx.wallets.find(
    (w) => w.cleanWins === 1 && w.flaggedCount === 0 && w.cleanRealizedPnl > 1000
  );
  const sampleFlagged = idx.wallets.find((w) => w.flaggedCount > 0);

  const samples: WalletCohortSample[] = [];
  const pushSample = (w: MatrixWalletRow | undefined, label: string) => {
    if (!w || samples.some((s) => s.address === w.address)) return;
    samples.push({
      address: w.address,
      label,
      cleanWins: w.cleanWins,
      cleanRealizedPnl: w.cleanRealizedPnl,
      flaggedCount: w.flaggedCount,
    });
  };
  pushSample(topRepeatByWins, "Most Repeat Wins");
  pushSample(topRepeatByPnl, "Top Repeat PnL");
  pushSample(sampleOneHit, "One-Hit Winner");
  pushSample(sampleFlagged, "Diagnostic Bot Sample (Excluded)");

  const cohortStats = {
    totalCleanWallets: idx.overview.counts.cleanWallets,
    totalWinningWallets: idx.overview.counts.winningWallets,
    repeatWinners: idx.overview.counts.repeatWinners,
    medianWinnerPnl,
    p90WinnerPnl,
    maxWinsObserved: idx.winningSortedByWinsAsc[idx.winningSortedByWinsAsc.length - 1] ?? 0,
  };

  if (!address) {
    return {
      generated: idx.generated,
      attribution: idx.overview.attribution,
      thresholds: idx.thresholds,
      samples,
      cohortStats,
      result: null,
    };
  }

  const trimmed = address.trim();
  const wallet = idx.walletMap.get(trimmed) ?? null;
  const records = idx.rows
    .filter((r) => r.address === trimmed)
    .sort((a, b) => Date.parse(a.created) - Date.parse(b.created));

  const solanaLive = await getSolanaAccountBalance(trimmed).catch(() => undefined);

  if (!wallet) {
    return {
      generated: idx.generated,
      attribution: idx.overview.attribution,
      thresholds: idx.thresholds,
      samples,
      cohortStats,
      result: {
        address: trimmed,
        walletUrl: buildWalletUrl(cfg.SOLANA_EXPLORER_ACCOUNT_BASE, trimmed),
        inCohort: false,
        classification: "NOT_IN_COHORT",
        cleanWins: 0,
        cleanTokens: 0,
        totalAppearances: 0,
        flaggedCount: 0,
        botReasons: [],
        cleanRealizedPnl: 0,
        totalUnrealizedPnl: 0,
        pnlPercentile: null,
        pnlRank: null,
        winsPercentile: null,
        winsRank: null,
        cohortsWon: [],
        records: [],
        distributionBins: buildPnlHistogram(sortedPnl, null),
        solanaLive,
      },
    };
  }

  const classification =
    wallet.flaggedCount > 0 && wallet.cleanWins === 0
      ? "INFRASTRUCTURE_FLAGGED"
      : wallet.repeat
      ? "REPEAT_WINNER"
      : wallet.cleanWins === 1
      ? "ONE_HIT_WINNER"
      : "TRACKED_NON_WINNER";

  const pnlStats =
    wallet.cleanWins >= 1
      ? computePercentileRank(idx.winningSortedByPnlAsc, wallet.cleanRealizedPnl)
      : null;
  const winStats =
    wallet.cleanWins >= 1
      ? computePercentileRank(idx.winningSortedByWinsAsc, wallet.cleanWins)
      : null;

  return {
    generated: idx.generated,
    attribution: idx.overview.attribution,
    thresholds: idx.thresholds,
    samples,
    cohortStats,
    result: {
      address: wallet.address,
      walletUrl: wallet.walletUrl,
      inCohort: true,
      classification,
      cleanWins: wallet.cleanWins,
      cleanTokens: wallet.cleanTokens,
      totalAppearances: wallet.totalAppearances,
      flaggedCount: wallet.flaggedCount,
      botReasons: wallet.botReasons,
      cleanRealizedPnl: wallet.cleanRealizedPnl,
      totalUnrealizedPnl: wallet.totalUnrealizedPnl,
      pnlPercentile: pnlStats ? pnlStats.percentile : null,
      pnlRank: pnlStats ? pnlStats.rank : null,
      winsPercentile: winStats ? winStats.percentile : null,
      winsRank: winStats ? winStats.rank : null,
      cohortsWon: wallet.cohortsWon,
      records,
      distributionBins: buildPnlHistogram(
        sortedPnl,
        wallet.cleanWins >= 1 ? wallet.cleanRealizedPnl : null
      ),
      solanaLive,
    },
  };
}

export function getStudyIndexForAutopsy(): {
  generated: string;
  tokensWithData: StudyTokenItem[];
  rowsByPool: Map<string, StudyTraderRow[]>;
} {
  const idx = loadAndComputeStudyIndex();
  return {
    generated: idx.generated,
    tokensWithData: idx.tokensWithData,
    rowsByPool: idx.rowsByPool,
  };
}
