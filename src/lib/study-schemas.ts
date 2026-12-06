import { z } from "zod";

export const COHORT_IDS = ["A", "B", "C"] as const;
export type CohortId = (typeof COHORT_IDS)[number];

export const MATRIX_FILTERS = ["all", "repeat", "one_hit", "flagged"] as const;
export type MatrixFilter = (typeof MATRIX_FILTERS)[number];

export type BotFlagReason = "PNL_CEILING" | "BALANCE_CEILING" | "TRADE_CEILING";

export const SolanaBase58Schema = z
  .string()
  .trim()
  .regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "Enter a valid Solana base58 address (32-44 chars)");

export const StudyMatrixQuerySchema = z.object({
  cohort: z.enum(["all", "A", "B", "C"]).optional().default("all"),
  filter: z.enum(MATRIX_FILTERS).optional().default("all"),
  search: z.string().trim().max(64).optional().default(""),
  token: z.string().trim().max(64).optional().default(""),
  page: z.coerce.number().int().min(1).max(100).optional().default(1),
  perPage: z.coerce.number().int().min(10).max(100).optional().default(25),
});

export const WalletRankQuerySchema = z.object({
  address: SolanaBase58Schema.optional(),
});

export const AutopsyQuerySchema = z.object({
  refresh: z.enum(["true", "false"]).optional().default("false"),
});

export const AutopsyPoolParamSchema = SolanaBase58Schema;

export interface BotConfigThresholds {
  pnlCeilingUsd: number;
  balanceCeiling: number;
  tradeCeiling: number;
}

export interface StudyTokenItem {
  token: string;
  symbol: string;
  pool: string;
  created: string;
  cohort: CohortId | null;
  status: number;
  traders: number;
  winners: number;
  tracked: number;
  flaggedRows: number;
  totalProfit: number;
  top1Share: number;
  top5Share: number;
  top10Share: number;
  poolUrl: string | null;
  sourceEndpoint: string;
}

export interface StudyTraderRow {
  token: string;
  symbol: string;
  pool: string;
  cohort: CohortId;
  created: string;
  address: string;
  realized: number;
  unrealized: number;
  buys: number;
  sells: number;
  balance: number;
  avgBuy: number;
  avgSell: number;
  bot: boolean;
  botReasons: BotFlagReason[];
  win: boolean;
  sourceEndpoint: string;
  poolUrl: string | null;
  walletUrl: string | null;
}

export interface CohortSummary {
  cohort: CohortId;
  label: string;
  tokenCount: number;
  dateStart: string;
  dateEnd: string;
  cleanWallets: number;
  winners: number;
  flaggedRows: number;
  totalProfitUsd: number;
  medianTop1Share: number;
  medianTop5Share: number;
}

export interface StudyOverviewData {
  generated: string;
  callsRecorded: number;
  attribution: string;
  thresholds: BotConfigThresholds;
  headline: {
    question: string;
    verdict: string;
    repeatWinnerRate: number;
    oneHitShare: number;
    baseWinnerRate: number;
    cohortAToBRate: number;
    cohortAToCRate: number;
    cohortBToCRate: number;
    cohortAToAnyNextRate: number;
    cohortAToBCount: number;
    cohortAToCCount: number;
    cohortBToCCount: number;
    cohortAToAnyNextCount: number;
    cohortAWinners: number;
    cohortBWinners: number;
    cohortCWinners: number;
  };
  counts: {
    totalTokensPolled: number;
    tokensWithTraderData: number;
    tokensWithoutTraderData: number;
    rawTraderRows: number;
    cleanTraderRows: number;
    flaggedBotRows: number;
    cleanWallets: number;
    winningWallets: number;
    repeatWinners: number;
    oneHitWinners: number;
  };
  concentration: {
    meanTop1Share: number;
    medianTop1Share: number;
    meanTop5Share: number;
    medianTop5Share: number;
    meanTop10Share: number;
    medianTop10Share: number;
  };
  cohorts: CohortSummary[];
  tokensWithData: StudyTokenItem[];
  tokensWithoutData: StudyTokenItem[];
  sourceRequests: Array<{
    label: string;
    endpoint: string;
    count: number;
    description: string;
  }>;
  analytics: {
    botDistortion: {
      flaggedRows: number;
      cleanProfitUsd: number;
      flaggedProfitUsd: number;
      byReason: {
        PNL_CEILING: number;
        BALANCE_CEILING: number;
        TRADE_CEILING: number;
      };
    };
    walletDepth: {
      oneHitWinners: number;
      repeatTwoPlus: number;
      repeatThreePlus: number;
      repeatSharePct: number;
      repeatAvgPnlUsd: number;
      oneHitAvgPnlUsd: number;
    };
    concentrationBuckets: Array<{
      label: string;
      count: number;
    }>;
    topConcentratedTokens: StudyTokenItem[];
    healthiestTokens: StudyTokenItem[];
  };
}

export interface MatrixWalletRow {
  address: string;
  walletUrl: string | null;
  cleanWins: number;
  cleanTokens: number;
  totalAppearances: number;
  flaggedCount: number;
  botReasons: BotFlagReason[];
  cleanRealizedPnl: number;
  rawRealizedPnl: number;
  totalUnrealizedPnl: number;
  totalTrades: number;
  repeat: boolean;
  cohortsWon: CohortId[];
  cells: Record<
    string,
    {
      token: string;
      symbol: string;
      cohort: CohortId;
      realized: number;
      unrealized: number;
      buys: number;
      sells: number;
      balance: number;
      win: boolean;
      bot: boolean;
      botReasons: BotFlagReason[];
      sourceEndpoint: string;
      poolUrl: string | null;
    }
  >;
}

export interface StudyMatrixData {
  generated: string;
  attribution: string;
  thresholds: BotConfigThresholds;
  filters: {
    cohort: "all" | CohortId;
    filter: MatrixFilter;
    search: string;
    token: string;
    page: number;
    perPage: number;
  };
  totals: {
    matchingWallets: number;
    totalPages: number;
    repeatWallets: number;
    oneHitWallets: number;
    flaggedWallets: number;
  };
  tokens: StudyTokenItem[];
  wallets: MatrixWalletRow[];
  selectedWalletDetail: MatrixWalletRow | null;
}

export interface WalletCohortSample {
  address: string;
  label: string;
  cleanWins: number;
  cleanRealizedPnl: number;
  flaggedCount: number;
}

export interface WalletRankDistributionBin {
  label: string;
  minPnl: number;
  maxPnl: number;
  count: number;
  containsTarget: boolean;
}

export interface WalletRankData {
  generated: string;
  attribution: string;
  thresholds: BotConfigThresholds;
  samples: WalletCohortSample[];
  cohortStats: {
    totalCleanWallets: number;
    totalWinningWallets: number;
    repeatWinners: number;
    medianWinnerPnl: number;
    p90WinnerPnl: number;
    maxWinsObserved: number;
  };
  result: null | {
    address: string;
    walletUrl: string | null;
    inCohort: boolean;
    classification:
      | "REPEAT_WINNER"
      | "ONE_HIT_WINNER"
      | "TRACKED_NON_WINNER"
      | "INFRASTRUCTURE_FLAGGED"
      | "NOT_IN_COHORT";
    cleanWins: number;
    cleanTokens: number;
    totalAppearances: number;
    flaggedCount: number;
    botReasons: BotFlagReason[];
    cleanRealizedPnl: number;
    totalUnrealizedPnl: number;
    pnlPercentile: number | null;
    pnlRank: number | null;
    winsPercentile: number | null;
    winsRank: number | null;
    cohortsWon: CohortId[];
    records: StudyTraderRow[];
    distributionBins: WalletRankDistributionBin[];
    solanaLive?: {
      checked: boolean;
      lamports: number | null;
      solBalance: number | null;
      slot: number | null;
      endpointLabel: string;
    };
  };
}

export interface AutopsyTokenSummary {
  token: string;
  symbol: string;
  pool: string;
  cohort: CohortId;
  created: string;
  reserveUsd: number;
  fdvUsd: number | null;
  volume24hUsd: number;
  priceUsd: number;
  priceChange24hPct: number | null;
  txns24hBuys: number;
  txns24hSells: number;
  totalProfitUsd: number;
  top1Share: number;
  top5Share: number;
  winners: number;
  flaggedRows: number;
  deadStatus: "DRAINED" | "COLLAPSED" | "THIN" | "ACTIVE";
  poolUrl: string | null;
  sourceEndpoint: string;
}

export interface AutopsyCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}

export interface AutopsyEarlyExit {
  txHash: string;
  txUrl: string | null;
  timestamp: string;
  minutesSinceLaunch: number | null;
  sellerAddress: string;
  sellerUrl: string | null;
  volumeUsd: number;
  priceUsd: number;
  matchedCohortTrader: boolean;
  cohortRealizedPnl: number | null;
  cohortBotFlag: boolean;
  cohortBotReasons: BotFlagReason[];
}

export interface AutopsyDetailData {
  generated: string;
  attribution: string;
  token: AutopsyTokenSummary;
  vitals: {
    liquidityPeakEstUsd: number;
    currentReserveUsd: number;
    reserveDrainPct: number | null;
    peakPriceUsd: number;
    peakPriceAt: string | null;
    currentPriceUsd: number;
    drawdownFromPeakPct: number | null;
    whenItDied: string | null;
    lifespanMinutes: number | null;
    causeLabel: string;
  };
  firstExit: AutopsyEarlyExit | null;
  whoLeftFirst: Array<{
    address: string;
    walletUrl: string | null;
    realizedPnl: number;
    unrealizedPnl: number;
    buys: number;
    sells: number;
    remainingBalance: number;
    fullExit: boolean;
    bot: boolean;
    botReasons: BotFlagReason[];
    earliestObservedSellAt: string | null;
    earliestObservedSellUsd: number | null;
    earliestSellTxUrl: string | null;
  }>;
  timelineCandles: AutopsyCandle[];
  timelineEvents: Array<{
    secondMark: number;
    phase: "LAUNCH" | "PEAK" | "FIRST_EXIT" | "COLLAPSE" | "FLATLINE";
    title: string;
    detail: string;
    timestamp: string | null;
  }>;
  sourceRequests: Array<{
    label: string;
    endpoint: string;
    status: number;
  }>;
}
