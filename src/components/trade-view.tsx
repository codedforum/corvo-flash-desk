"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  RefreshIcon,
  SearchIcon,
  ShieldLockIcon,
} from "./icons";
import { SourceRequestBadge } from "./source-badge";
import { DeskBrainPanel } from "./desk-brain-panel";
import { Premium3DStage } from "./visuals";
import { formatCompactUsd, formatDateTimeUtc, formatFillBps, formatGateCheckValue, formatPriceUsd, shortAddress } from "./format";
import { orbAddressUrl, orbTokenUrl, orbTxUrl } from "@/lib/orb";
import type { GateCandidateItem, GateEvaluationResult, PoolTradeRow } from "@/lib/gate-service";
import type { PersistedFillRecord, PersistedOrderRecord } from "@/lib/fills-store";
import type { ChartCandle } from "@/app/api/pool/chart/route";
import type { PortfolioHoldingRow } from "@/app/api/portfolio/route";
import type { UnifiedTokenResult } from "@/app/api/tokens/search/route";
import {
  buildMobileWalletDeepLinks,
  ConnectedSolanaSigner,
  connectSolanaWalletById,
  initWalletStandardDiscovery,
  listSolanaWalletOptions,
  WalletOptionItem,
} from "@/lib/solana-wallet";

const SHORT_GATE_LABELS: Record<string, string> = {
  mint_authority: "Mint auth",
  freeze_authority: "Freeze auth",
  top10: "Top 10",
  dev_holding: "Dev share",
  pool_age: "Pool age",
  liquidity: "Liquidity",
  size_vs_depth: "Size / depth",
};

interface SafetyStatus {
  configured: boolean;
  submitEnabled: boolean;
  killSwitch: boolean;
  maxTradeUsd: number;
  dailyCapUsd: number;
  maxSlippageBps: number;
  feeBps: number;
  tgAuthConfigured: boolean;
  dailySpendUsd?: number;
}

interface TxModalState {
  phase: "pending" | "success" | "error";
  action: string;
  title: string;
  summary: string;
  symbol?: string;
  venue?: string;
  sizeLabel?: string;
  outLabel?: string;
  txSignature?: string;
  orderId?: string;
  tokenMint?: string;
  poolAddress?: string;
}

interface BrowserWalletWindow extends Window {
  Telegram?: {
    WebApp?: {
      initData?: string;
      initDataUnsafe?: { user?: { id?: number; username?: string } };
    };
  };
}

interface FlashRawInstruction {
  programId: string;
  accounts: Array<{ pubkey: string; isSigner?: boolean; isWritable?: boolean }>;
  data: string;
}

interface QuotePayload {
  venue: "definitive-flash" | "jupiter";
  isPreviewQuote?: boolean;
  orderType: "market" | "limit";
  side: "buy" | "sell";
  token: string;
  contraAsset?: string;
  solUsd: number;
  solIn: number;
  qtyUi?: string;
  qtyAtomic: string;
  slippageBps: number;
  feeBps: number;
  flash: {
    ok: boolean;
    error?: string | null;
    quoteId?: string | null;
    routeLabel?: string;
    targetAsset?: string;
    contraAsset?: string;
    from?: { amount?: string; notional?: string; decimals?: number } | null;
    to?: { amount?: string; notional?: string; decimals?: number } | null;
    estimatedFeeUsd?: number | null;
    priceImpactPct?: number | null;
    needsSetup?: boolean;
    hasSponsoredUnlimitedOnly?: boolean;
    svm?: {
      orderMessage?: string;
      nonce?: string;
      deadline?: string | number;
      delegateIx?: FlashRawInstruction | null;
      ataSetupIxs?: FlashRawInstruction[];
    } | null;
  };
  jupiter: {
    ok?: boolean;
    error?: string;
    route?: string;
    inAmount?: string;
    outAmount?: string;
    outUi?: string | null;
    priceImpactPct?: number;
    swapTransaction?: string | null;
    unitsConsumed?: number | null;
    simErr?: unknown;
    simWarning?: string | null;
  };
  rankedRoutes?: Array<{
    venue: "definitive-flash" | "jupiter";
    label: string;
    available: boolean;
    isBest: boolean;
    outUi: string | null;
    outNum: number | null;
    feeBps: number;
    estimatedFeeUsd: number | null;
    impactPct: number | null;
    routeLabel: string | null;
    unitsConsumed: number | null;
    needsSetup: boolean;
    simWarning: string | null;
    error: string | null;
  }>;
}

interface DelegatedAccountItem {
  tokenAccount: string;
  mint: string;
  programId: string;
  delegate: string;
  delegatedAmountUi: string | null;
  delegatedAmountRaw: string;
}

type ChartTimeframe = "1m" | "5m" | "15m" | "1h";
type DeskTab = "orders" | "tape" | "portfolio" | "deposit" | "card" | "approvals" | "fills";

const WSOL_MINT = "So11111111111111111111111111111111111111112";
const QUICK_SIZES = [5, 10, 25, 50, 100];
const SLIPPAGE_PRESETS = [50, 100, 150, 300];

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function formatCandleClock(tsSec: number): string {
  const d = new Date(tsSec * 1000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} UTC`;
}

function PoolTerminalChart({
  candles,
  loading,
  timeframe,
  onTimeframeChange,
  onRefresh,
  spotPriceUsd,
  limitPriceUsd,
  poolName,
}: {
  candles: ChartCandle[];
  loading: boolean;
  timeframe: ChartTimeframe;
  onTimeframeChange: (tf: ChartTimeframe) => void;
  onRefresh: () => void;
  spotPriceUsd: number | null;
  limitPriceUsd: number | null;
  poolName: string | null;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const activeIdx =
    hoverIdx !== null && candles[hoverIdx] ? hoverIdx : Math.max(0, candles.length - 1);
  const activeCandle = candles[activeIdx] ?? null;

  const width = 820;
  const height = 300;
  const padLeft = 14;
  const padRight = 78;
  const padTop = 18;
  const volHeight = 48;
  const gapY = 12;
  const priceHeight = height - padTop - volHeight - gapY - 14;
  const innerW = width - padLeft - padRight;

  const priceValues = candles.flatMap((c) => [c.high, c.low]);
  if (spotPriceUsd && spotPriceUsd > 0) priceValues.push(spotPriceUsd);
  if (limitPriceUsd && limitPriceUsd > 0) priceValues.push(limitPriceUsd);

  const maxP = priceValues.length > 0 ? Math.max(...priceValues) : 1;
  const minP = priceValues.length > 0 ? Math.min(...priceValues) : 0;
  const span = Math.max(maxP - minP, maxP * 0.012, 1e-12);
  const maxVol = Math.max(1, ...candles.map((c) => c.volume));

  const yPrice = (p: number) => padTop + (1 - (p - minP) / span) * priceHeight;
  const yVolBase = height - 14;
  const stepX = innerW / Math.max(1, candles.length);

  return (
    <div className="border-b border-[#1d2636] bg-[#06080c]">
      {/* Chart Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1d2636] bg-[#0b0f16] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
          <span className="font-semibold text-[#f4f5f7]">
            {poolName || "Pool Price Action"}
          </span>
          {activeCandle ? (
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[#a1adbf]">
              <span>
                O <strong className="text-[#f4f5f7]">{formatPriceUsd(activeCandle.open)}</strong>
              </span>
              <span>
                H <strong className="text-[#22c55e]">{formatPriceUsd(activeCandle.high)}</strong>
              </span>
              <span>
                L <strong className="text-[#ef4444]">{formatPriceUsd(activeCandle.low)}</strong>
              </span>
              <span>
                C <strong className="text-[#f4f5f7]">{formatPriceUsd(activeCandle.close)}</strong>
              </span>
              <span>
                V <strong className="text-[#f97316]">{formatCompactUsd(activeCandle.volume)}</strong>
              </span>
              <span className="hidden sm:inline text-[#7c899e]">
                {formatCandleClock(activeCandle.timestamp)}
              </span>
            </div>
          ) : loading ? (
            <span className="text-[11px] text-[#a1adbf]">Loading OHLCV candles...</span>
          ) : (
            <span className="text-[11px] text-[#7c899e]">Select a token pool to load OHLCV</span>
          )}
        </div>

        <div className="flex items-center gap-1 font-mono text-[11px]">
          {(["1m", "5m", "15m", "1h"] as const).map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => onTimeframeChange(tf)}
              className={`rounded px-2 py-1 font-semibold transition-colors ${
                timeframe === tf
                  ? "bg-[#f97316] text-[#06080c]"
                  : "border border-[#1d2636] bg-[#06080c] text-[#a1adbf] hover:text-[#f4f5f7]"
              }`}
            >
              {tf}
            </button>
          ))}
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh pool OHLCV chart"
            className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded border border-[#1d2636] bg-[#06080c] text-[#a1adbf] hover:border-[#f97316] hover:text-[#f4f5f7]"
          >
            <RefreshIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Candlestick + Volume Canvas */}
      <div className="relative px-2 py-2 sm:px-3">
        {loading ? (
          <div className="flex h-[296px] items-center justify-center font-mono text-xs text-[#a1adbf]">
            Loading CoinGecko pool candles...
          </div>
        ) : candles.length === 0 ? (
          <div className="flex h-[296px] flex-col items-center justify-center gap-2 font-mono text-xs text-[#a1adbf]">
            <span>No recent OHLCV candles returned for this pool window.</span>
            <span className="text-[11px] text-[#7c899e]">
              Switch timeframe above or check Spot Reference {formatPriceUsd(spotPriceUsd)}.
            </span>
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-[260px] w-full select-none sm:h-[300px]"
            role="img"
            aria-label="Interactive pool OHLCV candlestick and volume chart"
            onMouseLeave={() => setHoverIdx(null)}
          >
            {/* Gridlines & Right Price Scale */}
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const pVal = maxP - frac * span;
              const y = padTop + frac * priceHeight;
              return (
                <g key={frac}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#141c28"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={width - padRight + 8}
                    y={y + 3}
                    fill="#8c98ad"
                    fontFamily="ui-monospace, monospace"
                    fontSize="10"
                  >
                    {formatPriceUsd(pVal).replace("$", "")}
                  </text>
                </g>
              );
            })}

            {/* Divider between price pane and volume pane */}
            <line
              x1={padLeft}
              y1={padTop + priceHeight + 5}
              x2={width - padRight}
              y2={padTop + priceHeight + 5}
              stroke="#1d2636"
            />

            {/* Candles & Volume Bars */}
            {candles.map((c, idx) => {
              const cx = padLeft + idx * stepX + stepX / 2;
              const isUp = c.close >= c.open;
              const color = isUp ? "#22c55e" : "#ef4444";
              const yH = yPrice(c.high);
              const yL = yPrice(c.low);
              const yO = yPrice(c.open);
              const yC = yPrice(c.close);
              const bodyTop = Math.min(yO, yC);
              const bodyH = Math.max(2, Math.abs(yC - yO));
              const bodyW = Math.min(11, Math.max(3, stepX * 0.56));
              const volH = Math.max(2, (c.volume / maxVol) * (volHeight - 6));

              return (
                <g
                  key={c.timestamp}
                  onMouseEnter={() => setHoverIdx(idx)}
                  className="cursor-crosshair"
                >
                  {hoverIdx === idx && (
                    <line
                      x1={cx}
                      y1={padTop}
                      x2={cx}
                      y2={yVolBase}
                      stroke="#2b374d"
                      strokeDasharray="2 2"
                    />
                  )}
                  <rect
                    x={cx - stepX / 2}
                    y={padTop}
                    width={stepX}
                    height={yVolBase - padTop}
                    fill="transparent"
                  />
                  <rect
                    x={cx - bodyW / 2}
                    y={yVolBase - volH}
                    width={bodyW}
                    height={volH}
                    rx="1"
                    fill={color}
                    fillOpacity={hoverIdx === idx ? 0.55 : 0.25}
                  />
                  <line x1={cx} y1={yH} x2={cx} y2={yL} stroke={color} strokeWidth="1.25" />
                  <rect
                    x={cx - bodyW / 2}
                    y={bodyTop}
                    width={bodyW}
                    height={bodyH}
                    rx="1"
                    fill={color}
                  />
                </g>
              );
            })}

            {/* Spot Price Guide */}
            {spotPriceUsd && spotPriceUsd > 0 && (
              <g>
                <line
                  x1={padLeft}
                  y1={yPrice(spotPriceUsd)}
                  x2={width - padRight}
                  y2={yPrice(spotPriceUsd)}
                  stroke="#f97316"
                  strokeWidth="1.3"
                  strokeDasharray="5 3"
                />
                <rect
                  x={width - padRight + 2}
                  y={Math.max(4, yPrice(spotPriceUsd) - 9)}
                  width={padRight - 4}
                  height="18"
                  rx="3"
                  fill="#f97316"
                />
                <text
                  x={width - padRight + 6}
                  y={Math.max(16, yPrice(spotPriceUsd) + 3)}
                  fill="#06080c"
                  fontFamily="ui-monospace, monospace"
                  fontSize="9.5"
                  fontWeight="700"
                >
                  {formatPriceUsd(spotPriceUsd).replace("$", "")}
                </text>
              </g>
            )}

            {/* Limit Order Target Line */}
            {limitPriceUsd && limitPriceUsd > 0 && (
              <g>
                <line
                  x1={padLeft}
                  y1={yPrice(limitPriceUsd)}
                  x2={width - padRight}
                  y2={yPrice(limitPriceUsd)}
                  stroke="#0052FF"
                  strokeWidth="1.5"
                  strokeDasharray="4 2"
                />
                <rect
                  x={padLeft + 4}
                  y={Math.max(4, yPrice(limitPriceUsd) - 18)}
                  width="112"
                  height="16"
                  rx="3"
                  fill="#0052FF"
                />
                <text
                  x={padLeft + 9}
                  y={Math.max(15, yPrice(limitPriceUsd) - 7)}
                  fill="#f4f5f7"
                  fontFamily="ui-monospace, monospace"
                  fontSize="9"
                  fontWeight="700"
                >
                  LIMIT {formatPriceUsd(limitPriceUsd)}
                </text>
              </g>
            )}
          </svg>
        )}
      </div>
    </div>
  );
}

export function TradeView({
  initialCandidates,
  initialSafety,
  initialOrders,
  initialFills,
  initialToken = "",
  initialSize = 100,
  initialGateOpen = false,
}: {
  initialCandidates: GateCandidateItem[];
  initialSafety: SafetyStatus;
  initialOrders: PersistedOrderRecord[];
  initialFills: PersistedFillRecord[];
  initialToken?: string;
  initialSize?: number;
  initialGateOpen?: boolean;
}) {
  const defaultCand = initialCandidates[0];
  const [tokenInput, setTokenInput] = useState(initialToken || defaultCand?.token || WSOL_MINT);
  const [gateProofOpen, setGateProofOpen] = useState(initialGateOpen);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [sizeInput, setSizeInput] = useState(String(initialSize));
  const [sellQtyInput, setSellQtyInput] = useState("");
  const [orderType, setOrderType] = useState<"market" | "limit">("market");
  const [limitPriceInput, setLimitPriceInput] = useState("");
  const [paperMode, setPaperMode] = useState(false);
  const [livePulse, setLivePulse] = useState(true);
  const [mobilePane, setMobilePane] = useState<"trade" | "chart" | "ledger">("trade");

  const [safety, setSafety] = useState<SafetyStatus>(initialSafety);
  const [userMaxTradeUsd, setUserMaxTradeUsd] = useState(
    String(Math.min(initialSafety.maxTradeUsd, 250))
  );
  const [userDailyCapUsd, setUserDailyCapUsd] = useState(String(initialSafety.dailyCapUsd));
  const [userSlippageBps, setUserSlippageBps] = useState("150");
  const [userKillSwitch, setUserKillSwitch] = useState(initialSafety.killSwitch);

  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [walletKind, setWalletKind] = useState<string | null>(null);
  const [activeSigner, setActiveSigner] = useState<ConnectedSolanaSigner | null>(null);
  const [walletOptions, setWalletOptions] = useState<WalletOptionItem[]>([
    { id: "phantom", label: "Phantom", detected: false },
    { id: "solflare", label: "Solflare", detected: false },
    { id: "backpack", label: "Backpack", detected: false },
  ]);
  const [showMobileLinks, setShowMobileLinks] = useState(false);
  const [tgIdentity, setTgIdentity] = useState<string | null>(null);
  const [walletStatus, setWalletStatus] = useState<string | null>(null);

  const [gateLoading, setGateLoading] = useState(false);
  const [gateResult, setGateResult] = useState<GateEvaluationResult | null>(null);
  const [gateError, setGateError] = useState<string | null>(null);

  const [chartTf, setChartTf] = useState<ChartTimeframe>("5m");
  const [chartCandles, setChartCandles] = useState<ChartCandle[]>([]);
  const [chartLoading, setChartLoading] = useState(false);
  const [poolTrades, setPoolTrades] = useState<PoolTradeRow[]>([]);

  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteData, setQuoteData] = useState<QuotePayload | null>(null);
  const [selectedVenue, setSelectedVenue] = useState<"definitive-flash" | "jupiter" | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const [execLoading, setExecLoading] = useState(false);
  const [execMessage, setExecMessage] = useState<string | null>(null);
  const [execError, setExecError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<DeskTab>("orders");
  const [orders, setOrders] = useState<PersistedOrderRecord[]>(initialOrders);
  const visibleOrders = useMemo(
    () =>
      orders.filter(
        (o) => !(o.venue === "paper" && o.symbol === "TOKEN" && Number(o.sizeUsd) <= 1)
      ),
    [orders]
  );
  const [flashOrders, setFlashOrders] = useState<Array<Record<string, unknown>>>([]);
  const [recentFills] = useState<PersistedFillRecord[]>(initialFills);
  const [delegations, setDelegations] = useState<DelegatedAccountItem[]>([]);
  const [delegationsLoading, setDelegationsLoading] = useState(false);
  const [revokeStatus, setRevokeStatus] = useState<string | null>(null);
  const [copiedMint, setCopiedMint] = useState(false);
  const [copiedBlink, setCopiedBlink] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<UnifiedTokenResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const [portfolioWalletInput, setPortfolioWalletInput] = useState("");
  const [portfolioHoldings, setPortfolioHoldings] = useState<PortfolioHoldingRow[]>([]);
  const [portfolioTotalUsd, setPortfolioTotalUsd] = useState<number>(0);
  const [portfolioNativeSol, setPortfolioNativeSol] = useState<number>(0);
  const [portfolioLoading, setPortfolioLoading] = useState(false);
  const [portfolioError, setPortfolioError] = useState<string | null>(null);
  const [copiedDeposit, setCopiedDeposit] = useState(false);

  const [cardMode, setCardMode] = useState<"pnl" | "grade">("pnl");
  const [cardPnlPct, setCardPnlPct] = useState("24.8");
  const [cardBps, setCardBps] = useState("-6");
  const [cardGrade, setCardGrade] = useState("A");
  const [copiedCardUrl, setCopiedCardUrl] = useState(false);

  const [tgLoginSession, setTgLoginSession] = useState<{
    code: string;
    secret: string;
    url: string;
    bot: string;
    expiresAt: number;
  } | null>(null);
  const [cancelOrderLoadingId, setCancelOrderLoadingId] = useState<string | null>(null);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [walletSwitchMode, setWalletSwitchMode] = useState(false);
  const [copiedWalletAddr, setCopiedWalletAddr] = useState(false);
  const [txModal, setTxModal] = useState<TxModalState | null>(null);
  const [copiedTxSig, setCopiedTxSig] = useState(false);

  useEffect(() => {
    if (!walletModalOpen && !txModal) return;
    function onKeyDown(ev: KeyboardEvent) {
      if (ev.key === "Escape") {
        setWalletModalOpen(false);
        setWalletSwitchMode(false);
        setTxModal(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [walletModalOpen, txModal]);

  const effectiveKillSwitch = safety.killSwitch || userKillSwitch;
  const effectivePerTradeCap = Math.min(
    safety.maxTradeUsd,
    Math.max(1, Number(userMaxTradeUsd || safety.maxTradeUsd))
  );
  const effectiveDailyCap = Math.min(
    safety.dailyCapUsd,
    Math.max(1, Number(userDailyCapUsd || safety.dailyCapUsd))
  );
  const effectiveSlippageBps = Math.min(
    safety.maxSlippageBps,
    Math.max(10, Number(userSlippageBps || 150))
  );

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const dailySpentUsd = orders
    .filter((o) => o.createdAt.startsWith(todayPrefix) && o.venue !== "paper")
    .reduce((sum, o) => sum + o.sizeUsd, 0);

  const selectedTokenHolding = useMemo(
    () => portfolioHoldings.find((h) => h.mint === tokenInput.trim()) ?? null,
    [portfolioHoldings, tokenInput]
  );
  const canExecuteCurrentSide = side === "sell" || Boolean(gateResult?.pass);

  const sizeUsdNumeric = Math.max(
    0,
    side === "sell" && Number(sellQtyInput) > 0 && gateResult?.priceUsd
      ? Number(sellQtyInput) * gateResult.priceUsd
      : Number(sizeInput || 0)
  );
  const twoPctDepthUsd = gateResult?.poolLiquidity ? gateResult.poolLiquidity * 0.02 : 0;
  const depthUsagePct =
    twoPctDepthUsd > 0 ? Math.min(100, Math.round((sizeUsdNumeric / twoPctDepthUsd) * 100)) : 0;

  const pairPicks = useMemo(() => {
    const items = initialCandidates.slice(0, 5);
    const hasSol = items.some((c) => c.token === WSOL_MINT);
    return hasSol
      ? items
      : [
          ...items,
          {
            token: WSOL_MINT,
            symbol: "SOL",
            name: "Wrapped SOL",
            pool: "",
            poolName: "SOL / USDC",
            liquidityUsd: 0,
            volume24hUsd: 0,
            priceUsd: 0,
            priceChange24hPct: null,
            buys24h: 0,
            sells24h: 0,
            createdAt: null,
            source: "cohort" as const,
            poolUrl: null,
          },
        ];
  }, [initialCandidates]);

  async function loadPoolTelemetry(poolAddr: string, tf: ChartTimeframe) {
    if (!poolAddr) {
      setChartCandles([]);
      setPoolTrades([]);
      return;
    }
    setChartLoading(true);
    try {
      const [chartRes, tradesRes] = await Promise.all([
        fetch(`/api/pool/chart?pool=${encodeURIComponent(poolAddr)}&tf=${tf}`, {
          cache: "no-store",
        }).then((r) => (r.ok ? r.json() : null)),
        fetch(`/api/gate/candidates?pool=${encodeURIComponent(poolAddr)}`, {
          cache: "no-store",
        }).then((r) => (r.ok ? r.json() : null)),
      ]);
      if (chartRes && Array.isArray(chartRes.candles)) {
        setChartCandles(chartRes.candles as ChartCandle[]);
      } else {
        setChartCandles([]);
      }
      if (tradesRes && Array.isArray(tradesRes.trades)) {
        setPoolTrades(tradesRes.trades as PoolTradeRow[]);
      }
    } catch {
      setChartCandles([]);
    } finally {
      setChartLoading(false);
    }
  }

  async function runGate(token: string, sizeUsd: number) {
    const clean = token.trim();
    if (!clean) {
      setGateError("Enter a Solana token mint address.");
      return;
    }
    setGateLoading(true);
    setGateError(null);
    setQuoteData(null);
    setQuoteError(null);
    setExecMessage(null);
    setExecError(null);
    try {
      const res = await fetch(
        `/api/gate?token=${encodeURIComponent(clean)}&size=${encodeURIComponent(sizeUsd)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.issues?.[0]?.message || json?.error || `HTTP ${res.status}`);
      }
      const data = json as GateEvaluationResult;
      setGateResult(data);
      if (data.pool) {
        loadPoolTelemetry(data.pool, chartTf);
      } else {
        setChartCandles([]);
        setPoolTrades([]);
      }
    } catch (err) {
      setGateResult(null);
      setGateError(err instanceof Error ? err.message : "Pre-trade gate check failed");
    } finally {
      setGateLoading(false);
    }
  }

  useEffect(() => {
    if (tokenInput) {
      runGate(tokenInput, Number(sizeInput || 100));
    }
    initWalletStandardDiscovery(() => {
      setWalletOptions(listSolanaWalletOptions());
    });
    setWalletOptions(listSolanaWalletOptions());

    const w = typeof window !== "undefined" ? (window as BrowserWalletWindow) : null;
    if (safety.tgAuthConfigured && w?.Telegram?.WebApp?.initData?.trim()) {
      connectTelegramWallet();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!tgLoginSession) return;
    let active = true;
    const timer = setInterval(async () => {
      if (!active) return;
      if (Date.now() > tgLoginSession.expiresAt) {
        setTgLoginSession(null);
        setWalletStatus("Telegram login code expired. Click Telegram Login to try again.");
        return;
      }
      try {
        const res = await fetch("/api/tg-wallet/poll", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: tgLoginSession.code,
            secret: tgLoginSession.secret,
          }),
        });
        const json = (await res.json()) as {
          status?: string;
          ok?: boolean;
          address?: string;
          tgUserId?: string;
          username?: string | null;
          error?: string;
        };
        if (!active) return;
        if (json.status === "pending") return;
        if (json.status === "ok" && json.address) {
          setTgLoginSession(null);
          setWalletSwitchMode(false);
          setWalletAddress(json.address);
          setWalletKind("telegram");
          setTgIdentity(json.username ? `@${json.username}` : `TG #${json.tgUserId}`);
          setWalletStatus(
            `Logged in via Telegram (${json.username ? `@${json.username}` : `ID ${json.tgUserId}`})`
          );
          await Promise.all([refreshOrders(json.address), refreshPortfolio(json.address)]);
          return;
        }
        if (json.status === "expired" || json.status === "error") {
          setTgLoginSession(null);
          setWalletStatus(json.error || "Telegram sign-in expired. Start again.");
        }
      } catch {
        // Ignore transient poll error
      }
    }, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [tgLoginSession]);

  // Live 15s terminal pulse for active pool OHLCV + tape + open Flash orders
  useEffect(() => {
    if (!livePulse || !gateResult?.pool) return;
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (gateResult?.pool) loadPoolTelemetry(gateResult.pool, chartTf);
      if (walletAddress) refreshOrders(walletAddress);
    }, 15_000);
    return () => clearInterval(interval);
  }, [livePulse, gateResult?.pool, chartTf, walletAddress]);

  // Debounced auto-quote when pair, side, size, mode, or slippage changes
  useEffect(() => {
    if (!canExecuteCurrentSide || quoteLoading) return;
    if (orderType === "limit" && !(Number(limitPriceInput) > 0)) return;
    if (!(sizeUsdNumeric > 0) || sizeUsdNumeric > effectivePerTradeCap) return;
    const timer = setTimeout(() => {
      fetchLiveQuote();
    }, 550);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    tokenInput,
    side,
    sizeInput,
    sellQtyInput,
    orderType,
    limitPriceInput,
    userSlippageBps,
    gateResult?.pass,
    walletAddress,
  ]);

  async function handleTimeframeChange(tf: ChartTimeframe) {
    setChartTf(tf);
    if (gateResult?.pool) {
      await loadPoolTelemetry(gateResult.pool, tf);
    }
  }

  async function refreshOrders(addr?: string | null) {
    try {
      const qs = addr ? `?wallet=${encodeURIComponent(addr)}` : "";
      const res = await fetch(`/api/flash/order${qs}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        orders?: PersistedOrderRecord[];
        flashOrders?: Array<Record<string, unknown>>;
        safety?: SafetyStatus;
      };
      if (Array.isArray(json.orders)) setOrders(json.orders);
      if (Array.isArray(json.flashOrders)) setFlashOrders(json.flashOrders);
      if (json.safety) setSafety(json.safety);
    } catch {
      // Ignore refresh failure
    }
  }

  async function refreshDelegations(addr: string) {
    setDelegationsLoading(true);
    try {
      const res = await fetch(`/api/flash/revoke?owner=${encodeURIComponent(addr)}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json()) as { delegations?: DelegatedAccountItem[] };
      setDelegations(json.delegations ?? []);
    } catch {
      // Ignore delegation scan failure
    } finally {
      setDelegationsLoading(false);
    }
  }

  async function connectBrowserWallet(walletId: string) {
    setWalletStatus(null);
    setExecError(null);
    setShowMobileLinks(false);
    try {
      const signer = await connectSolanaWalletById(walletId);
      setTgLoginSession(null);
      setWalletSwitchMode(false);
      setActiveSigner(signer);
      setWalletAddress(signer.address);
      setWalletKind(signer.id);
      setTgIdentity(null);
      setWalletStatus(`Connected ${signer.name}`);
      await Promise.all([
        refreshOrders(signer.address),
        refreshDelegations(signer.address),
        refreshPortfolio(signer.address),
      ]);
    } catch (err) {
      setShowMobileLinks(true);
      setWalletStatus(
        err instanceof Error ? err.message : "Wallet extension was not detected."
      );
    }
  }

  async function refreshPortfolio(addr: string) {
    const clean = addr.trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean)) {
      setPortfolioError("Enter a valid Solana wallet address to inspect live holdings.");
      return;
    }
    setPortfolioLoading(true);
    setPortfolioError(null);
    setPortfolioWalletInput(clean);
    try {
      const res = await fetch(`/api/portfolio?wallet=${encodeURIComponent(clean)}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        tokens?: PortfolioHoldingRow[];
        totalUsd?: number;
        nativeSol?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setPortfolioHoldings(json.tokens ?? []);
      setPortfolioTotalUsd(Number(json.totalUsd ?? 0));
      setPortfolioNativeSol(Number(json.nativeSol ?? 0));
    } catch (err) {
      setPortfolioError(err instanceof Error ? err.message : "Failed to load portfolio");
    } finally {
      setPortfolioLoading(false);
    }
  }

  async function runTokenSearch(query: string) {
    const clean = query.trim();
    if (!clean) {
      setSearchResults([]);
      setSearchOpen(false);
      return;
    }
    setSearchLoading(true);
    setSearchOpen(true);
    try {
      const res = await fetch(`/api/tokens/search?q=${encodeURIComponent(clean)}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as { tokens?: UnifiedTokenResult[] };
      setSearchResults(json.tokens ?? []);
    } catch {
      setSearchResults([]);
    } finally {
      setSearchLoading(false);
    }
  }

  async function connectTelegramWallet() {
    if (!safety.tgAuthConfigured) {
      setWalletStatus("Telegram login is not configured on this server.");
      return;
    }
    setWalletStatus(null);
    const w = typeof window !== "undefined" ? (window as BrowserWalletWindow) : null;
    const initData = w?.Telegram?.WebApp?.initData?.trim() || "";

    if (initData) {
      try {
        const res = await fetch("/api/tg-wallet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ initData }),
        });
        const json = (await res.json()) as {
          address?: string;
          tgUserId?: string;
          username?: string | null;
          error?: string;
        };
        if (!res.ok || !json.address) {
          throw new Error(json.error || `Telegram auth HTTP ${res.status}`);
        }
        setTgLoginSession(null);
        setWalletAddress(json.address);
        setWalletKind("telegram");
        setTgIdentity(json.username ? `@${json.username}` : `TG #${json.tgUserId}`);
        setWalletStatus(
          `Verified Telegram Mini App (${json.username ? `@${json.username}` : `ID ${json.tgUserId}`})`
        );
        await Promise.all([refreshOrders(json.address), refreshPortfolio(json.address)]);
      } catch (err) {
        setWalletStatus(err instanceof Error ? err.message : "Telegram login failed.");
      }
      return;
    }

    try {
      setWalletStatus("Generating secure one-time Telegram confirmation link...");
      const res = await fetch("/api/tg-wallet/begin", { method: "POST" });
      const json = (await res.json()) as {
        ok?: boolean;
        code?: string;
        secret?: string;
        expiresAt?: number;
        bot?: string;
        url?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.code || !json.secret || !json.url) {
        throw new Error(json.error || `Telegram login HTTP ${res.status}`);
      }
      setTgLoginSession({
        code: json.code,
        secret: json.secret,
        url: json.url,
        bot: json.bot || "CorvoFlashBot",
        expiresAt: json.expiresAt || Date.now() + 60_000,
      });
      setWalletStatus("Open Telegram, tap Start then Confirm to finish logging in from web.");
    } catch (err) {
      setWalletStatus(err instanceof Error ? err.message : "Could not start Telegram web login.");
    }
  }

  function disconnectWallet() {
    setWalletAddress(null);
    setWalletKind(null);
    setActiveSigner(null);
    setTgIdentity(null);
    setWalletStatus(null);
    setShowMobileLinks(false);
    setDelegations([]);
  }

  async function fetchLiveQuote(e?: FormEvent) {
    if (e) e.preventDefault();
    setQuoteError(null);
    setExecMessage(null);
    setExecError(null);

    const sellTokenQty = Number(sellQtyInput || 0);
    if (side === "sell" && (!Number.isFinite(sellTokenQty) || sellTokenQty <= 0)) {
      setQuoteError(`Enter ${gateResult?.symbol || "token"} quantity greater than 0 to sell.`);
      return;
    }

    const sizeUsd =
      side === "sell" && sellTokenQty > 0 && gateResult?.priceUsd
        ? Math.max(0.5, Number((sellTokenQty * gateResult.priceUsd).toFixed(2)))
        : Number(sizeInput || 0);

    if (!Number.isFinite(sizeUsd) || sizeUsd <= 0) {
      setQuoteError("Enter an order size greater than $0.");
      return;
    }
    if (sizeUsd > effectivePerTradeCap) {
      setQuoteError(`Size $${sizeUsd} exceeds your $${effectivePerTradeCap} per-trade cap.`);
      return;
    }
    if (!paperMode && dailySpentUsd + sizeUsd > effectiveDailyCap) {
      setQuoteError(`Daily spend cap ($${effectiveDailyCap}) would be exceeded.`);
      return;
    }
    if (orderType === "limit" && !(Number(limitPriceInput) > 0)) {
      setQuoteError("Enter a valid positive USD limit price for limit execution.");
      return;
    }

    setQuoteLoading(true);
    try {
      const res = await fetch("/api/flash/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: tokenInput.trim(),
          side,
          sizeUsd,
          qtyUiOverride: side === "sell" ? sellQtyInput.trim() : undefined,
          tokenDecimals: selectedTokenHolding?.decimals,
          orderType,
          maxSlippageBps: effectiveSlippageBps,
          limitNotionalPrice: orderType === "limit" ? limitPriceInput.trim() : undefined,
          funderAddress: walletAddress ?? undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.message || json?.error || `HTTP ${res.status}`);
      }
      setSelectedVenue(null);
      setQuoteData(json as QuotePayload);
    } catch (err) {
      setQuoteData(null);
      setQuoteError(err instanceof Error ? err.message : "Failed to fetch route quote");
    } finally {
      setQuoteLoading(false);
    }
  }

  async function executeTrade() {
    setExecError(null);
    setExecMessage(null);

    if (effectiveKillSwitch && !paperMode) {
      setExecError("Kill switch is active. Disengage the kill switch to sign live orders.");
      return;
    }
    if (!gateResult) {
      setExecError("Load market telemetry first.");
      return;
    }
    if (side === "buy" && !gateResult.pass) {
      setExecError("Pre-trade gate has locked buying for this token or order size.");
      return;
    }
    if (!quoteData) {
      setExecError("Preview a live quote first.");
      return;
    }

    const sellTokenQty = Number(sellQtyInput || 0);
    const sizeUsd =
      side === "sell" && sellTokenQty > 0 && gateResult.priceUsd
        ? Math.max(0.5, Number((sellTokenQty * gateResult.priceUsd).toFixed(2)))
        : Number(sizeInput || 0);
    const activeTokenMint = tokenInput.trim();
    const activeSymbol = gateResult.symbol || "TOKEN";
    const activeSizeLabel =
      side === "sell" && sellTokenQty > 0
        ? `${sellTokenQty} ${activeSymbol} ($${sizeUsd.toFixed(2)})`
        : `$${sizeUsd.toFixed(2)}`;
    const chosenRoute = quoteData.rankedRoutes?.find(
      (r) => r.venue === (selectedVenue || quoteData.venue)
    );
    const receiveSymbol =
      side === "sell"
        ? quoteData.contraAsset === "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
          ? "USDC"
          : "SOL"
        : activeSymbol;
    const rawOutAmount =
      chosenRoute?.outUi ||
      ((selectedVenue || quoteData.venue) === "definitive-flash" && quoteData.flash.ok
        ? quoteData.flash.to?.amount || ""
        : quoteData.jupiter.outAmount || "");
    const expectedOutLabel = rawOutAmount ? `${rawOutAmount} ${receiveSymbol}` : "--";

    if (paperMode) {
      setExecLoading(true);
      setTxModal({
        phase: "pending",
        action: `PAPER ${side.toUpperCase()}`,
        title: `Recording Demo ${side === "buy" ? "Buy" : "Sell"}`,
        summary: `Logging simulated ${activeSymbol} paper fill with zero mainnet spend...`,
        symbol: activeSymbol,
        venue: "Paper Desk",
        sizeLabel: activeSizeLabel,
        tokenMint: activeTokenMint,
        poolAddress: gateResult.pool || undefined,
      });
      try {
        const res = await fetch("/api/flash/order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            venue: "paper",
            targetAsset: activeTokenMint,
            contraAsset: WSOL_MINT,
            symbol: activeSymbol,
            side,
            qtyUi: quoteData.qtyUi,
            qtyAtomic: quoteData.qtyAtomic,
            orderType,
            funderAddress: walletAddress || WSOL_MINT,
            sizeUsd,
            maxSlippageBps: effectiveSlippageBps,
            quotedOutUi: quoteData.flash.ok
              ? quoteData.flash.to?.amount || ""
              : quoteData.jupiter.outAmount || "",
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || "Paper order failed");
        if (Array.isArray(json.orders)) setOrders(json.orders);
        setActiveTab("orders");
        if (typeof window !== "undefined" && window.innerWidth < 1024) setMobilePane("ledger");
        setExecMessage(null);
        setTxModal({
          phase: "success",
          action: `PAPER ${side.toUpperCase()}`,
          title: `Demo ${side === "buy" ? "Buy" : "Sell"} Recorded`,
          summary: `Simulated ${activeSymbol} execution persisted cleanly (zero mainnet spend).`,
          symbol: activeSymbol,
          venue: "Paper Desk",
          sizeLabel: activeSizeLabel,
          outLabel: expectedOutLabel,
          orderId: json.order?.id || json.orderId,
          tokenMint: activeTokenMint,
          poolAddress: gateResult.pool || undefined,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Paper order error";
        setTxModal({
          phase: "error",
          action: `PAPER ${side.toUpperCase()}`,
          title: "Paper Order Failed",
          summary: msg,
          symbol: activeSymbol,
          venue: "Paper Desk",
          sizeLabel: activeSizeLabel,
          tokenMint: activeTokenMint,
        });
      } finally {
        setExecLoading(false);
      }
      return;
    }

    if (!walletAddress || !activeSigner || walletKind === "telegram") {
      setExecError(
        walletKind === "telegram"
          ? "Telegram account authenticated for Portfolio and Deposit. Connect a Solana browser wallet (or switch Demo Paper Mode) to sign mainnet swaps."
          : "Connect a Solana wallet to sign mainnet orders."
      );
      return;
    }

    const chosenVenue = selectedVenue || quoteData.venue;
    const chosenVenueLabel =
      chosenVenue === "definitive-flash" ? "Definitive Flash" : "Jupiter Aggregator";
    setExecLoading(true);
    setTxModal({
      phase: "pending",
      action: chosenVenue === "definitive-flash" && orderType === "limit"
        ? "FLASH LIMIT"
        : `SOLANA ${side.toUpperCase()}`,
      title: "Preparing Transaction",
      summary: "Validating live route payload before requesting signature...",
      symbol: activeSymbol,
      venue: chosenVenueLabel,
      sizeLabel: activeSizeLabel,
      tokenMint: activeTokenMint,
      poolAddress: gateResult.pool || undefined,
    });
    try {
      let activeQuote = quoteData;
      if (activeQuote.isPreviewQuote || activeQuote.side !== side) {
        setTxModal((prev) =>
          prev
            ? {
                ...prev,
                title: "Binding Live Route",
                summary: "Binding live quote to connected Solana signer...",
              }
            : prev
        );
        const reRes = await fetch("/api/flash/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: activeTokenMint,
            side,
            sizeUsd,
            qtyUiOverride: side === "sell" ? sellQtyInput.trim() : undefined,
            tokenDecimals: selectedTokenHolding?.decimals,
            orderType,
            maxSlippageBps: effectiveSlippageBps,
            limitNotionalPrice: orderType === "limit" ? limitPriceInput.trim() : undefined,
            funderAddress: walletAddress,
          }),
        });
        const reJson = await reRes.json();
        if (!reRes.ok) throw new Error(reJson?.error || "Could not bind quote to wallet");
        activeQuote = reJson as QuotePayload;
        setQuoteData(activeQuote);
      }

      const targetVenue = selectedVenue || activeQuote.venue;
      const runFlash =
        targetVenue === "definitive-flash" &&
        activeQuote.flash.ok &&
        Boolean(activeQuote.flash.quoteId) &&
        Boolean(activeQuote.flash.svm?.orderMessage);
      const runJupiterFirst = targetVenue === "jupiter" && Boolean(activeQuote.jupiter.swapTransaction);

      if (!runJupiterFirst && runFlash && activeQuote.flash.quoteId && activeQuote.flash.svm?.orderMessage) {
        const svm = activeQuote.flash.svm;
        if (activeQuote.flash.hasSponsoredUnlimitedOnly) {
          throw new Error(
            "Flash returned only an unlimited sponsored delegation. Refusing to sign."
          );
        }

        if (activeQuote.flash.needsSetup) {
          setTxModal((prev) =>
            prev
              ? {
                  ...prev,
                  action: "SPL APPROVE",
                  title: "Preparing Setup Transaction",
                  summary: "Building exact-amount SPL Approve setup transaction...",
                  venue: "Definitive Flash",
                }
              : prev
          );
          const setupRes = await fetch("/api/flash/setup-tx", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              funder: walletAddress,
              orderMessage: svm.orderMessage,
              delegateIx: svm.delegateIx,
              ataSetupIxs: svm.ataSetupIxs ?? [],
            }),
          });
          const setupJson = (await setupRes.json()) as {
            ok?: boolean;
            transaction?: string | null;
            allExact?: boolean;
            error?: string;
          };
          if (!setupRes.ok || !setupJson.ok || !setupJson.allExact) {
            throw new Error(setupJson.error || "Could not build exact setup transaction.");
          }
          if (setupJson.transaction) {
            const setupTx = VersionedTransaction.deserialize(base64ToBytes(setupJson.transaction));
            if (!activeSigner.signAndSendTransaction) {
              throw new Error("Wallet lacks signAndSendTransaction for setup.");
            }
            setTxModal((prev) =>
              prev
                ? {
                    ...prev,
                    title: "Approve Setup Allowance",
                    summary: "Approve exact-amount SPL setup transaction in your wallet...",
                  }
                : prev
            );
            await activeSigner.signAndSendTransaction(setupTx);
          }
        }

        if (!activeSigner.signMessage) {
          throw new Error("Wallet does not support Ed25519 signMessage.");
        }
        setTxModal((prev) =>
          prev
            ? {
                ...prev,
                action: orderType === "limit" ? "FLASH LIMIT" : `FLASH ${side.toUpperCase()}`,
                title: "Confirm Flash Signature",
                summary: `Sign Flash ${side.toUpperCase()} intent message in wallet...`,
                venue: "Definitive Flash",
              }
            : prev
        );
        const sigBytes = await activeSigner.signMessage(
          new TextEncoder().encode(svm.orderMessage)
        );
        const userSignature = bs58.encode(sigBytes);

        setTxModal((prev) =>
          prev
            ? {
                ...prev,
                title: "Submitting to Definitive Flash",
                summary: "Dispatching signed execution intent to Definitive Flash...",
              }
            : prev
        );
        const submitRes = await fetch("/api/flash/order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            venue: "definitive-flash",
            quoteId: activeQuote.flash.quoteId,
            targetAsset: activeQuote.flash.targetAsset || activeTokenMint,
            contraAsset: activeQuote.flash.contraAsset || WSOL_MINT,
            symbol: activeSymbol,
            side,
            qtyUi: activeQuote.qtyUi,
            qtyAtomic: activeQuote.qtyAtomic,
            orderType,
            funderAddress: walletAddress,
            userSignature,
            svmNonce: svm.nonce,
            svmDeadline: svm.deadline,
            limitNotionalPrice: orderType === "limit" ? limitPriceInput.trim() : undefined,
            maxSlippageBps: effectiveSlippageBps,
            sizeUsd,
            quotedOutUi: activeQuote.flash.to?.amount || "",
          }),
        });
        const submitJson = await submitRes.json();
        if (!submitRes.ok || !submitJson.ok) {
          throw new Error(submitJson.error || "Flash order submission failed");
        }
        if (Array.isArray(submitJson.orders)) setOrders(submitJson.orders);
        setActiveTab("orders");
        if (typeof window !== "undefined" && window.innerWidth < 1024) setMobilePane("ledger");
        const flashTxSig =
          typeof submitJson.txHash === "string"
            ? submitJson.txHash
            : typeof submitJson.order?.signature === "string"
            ? submitJson.order.signature
            : undefined;
        setExecMessage(null);
        const flashOutUi =
          activeQuote.rankedRoutes?.find((r) => r.venue === "definitive-flash")?.outUi ||
          activeQuote.flash.to?.amount ||
          "";
        setTxModal({
          phase: "success",
          action: orderType === "limit" ? "FLASH LIMIT" : `FLASH ${side.toUpperCase()}`,
          title:
            orderType === "limit"
              ? `Flash Limit ${side === "buy" ? "Buy" : "Sell"} Placed`
              : `Flash ${side === "buy" ? "Buy" : "Sell"} Submitted`,
          summary:
            orderType === "limit"
              ? "Signed limit intent is active on the Definitive Flash book."
              : "Signed market intent dispatched cleanly via Definitive Flash.",
          symbol: activeSymbol,
          venue: "Definitive Flash",
          sizeLabel: activeSizeLabel,
          outLabel: flashOutUi ? `${flashOutUi} ${receiveSymbol}` : expectedOutLabel,
          txSignature: flashTxSig,
          orderId: submitJson.orderId || submitJson.order?.id,
          tokenMint: activeTokenMint,
          poolAddress: gateResult.pool || undefined,
        });
        await Promise.all([
          refreshOrders(walletAddress),
          refreshDelegations(walletAddress),
          refreshPortfolio(walletAddress),
        ]);
        return;
      }

      if (activeQuote.jupiter.swapTransaction) {
        if (!activeSigner.signAndSendTransaction) {
          throw new Error("Wallet lacks signAndSendTransaction.");
        }
        setTxModal((prev) =>
          prev
            ? {
                ...prev,
                action: `SOLANA ${side.toUpperCase()}`,
                title: "Approve Swap in Wallet",
                summary: `Approve Jupiter ${side.toUpperCase()} transaction in your wallet...`,
                venue: "Jupiter Aggregator",
              }
            : prev
        );
        const tx = VersionedTransaction.deserialize(
          base64ToBytes(activeQuote.jupiter.swapTransaction)
        );
        const txSignature = await activeSigner.signAndSendTransaction(tx);

        setTxModal((prev) =>
          prev
            ? {
                ...prev,
                title: "Recording Execution",
                summary: "Broadcasted to Solana mainnet. Persisting receipt in ledger...",
                txSignature,
              }
            : prev
        );
        const recRes = await fetch("/api/flash/order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            venue: "jupiter",
            targetAsset: activeTokenMint,
            contraAsset: activeQuote.contraAsset || WSOL_MINT,
            symbol: activeSymbol,
            side,
            qtyUi: activeQuote.qtyUi,
            qtyAtomic: activeQuote.qtyAtomic,
            orderType: "market",
            funderAddress: walletAddress,
            txSignature,
            maxSlippageBps: effectiveSlippageBps,
            sizeUsd,
            quotedOutUi: activeQuote.jupiter.outAmount || "",
          }),
        });
        const recJson = await recRes.json();
        if (Array.isArray(recJson.orders)) setOrders(recJson.orders);
        setActiveTab("orders");
        if (typeof window !== "undefined" && window.innerWidth < 1024) setMobilePane("ledger");
        setExecMessage(null);
        const jupOutUi =
          activeQuote.rankedRoutes?.find((r) => r.venue === "jupiter")?.outUi ||
          activeQuote.jupiter.outAmount ||
          "";
        setTxModal({
          phase: "success",
          action: `SOLANA ${side.toUpperCase()}`,
          title: `Solana ${side === "buy" ? "Buy" : "Sell"} Submitted`,
          summary: "Transaction signed and broadcast to Solana mainnet.",
          symbol: activeSymbol,
          venue: "Jupiter Aggregator",
          sizeLabel: activeSizeLabel,
          outLabel: jupOutUi ? `${jupOutUi} ${receiveSymbol}` : expectedOutLabel,
          txSignature,
          tokenMint: activeTokenMint,
          poolAddress: gateResult.pool || undefined,
        });
        await Promise.all([refreshOrders(walletAddress), refreshPortfolio(walletAddress)]);
        return;
      }

      throw new Error("No signable Flash payload or Jupiter transaction available.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Trade execution failed";
      setExecError(null);
      setTxModal((prev) => ({
        phase: "error",
        action: prev?.action || `SOLANA ${side.toUpperCase()}`,
        title: "Transaction Failed",
        summary: msg,
        symbol: activeSymbol,
        venue: prev?.venue || chosenVenueLabel,
        sizeLabel: activeSizeLabel,
        tokenMint: activeTokenMint,
      }));
    } finally {
      setExecLoading(false);
    }
  }

  async function cancelOpenFlashOrder(orderId: string) {
    if (!walletAddress || !activeSigner || walletKind === "telegram") {
      setExecError("Connect the Solana browser wallet that signed this order to cancel.");
      return;
    }
    if (!activeSigner.signMessage) {
      setExecError("Connected wallet does not support signMessage for Flash order cancellation.");
      return;
    }
    setCancelOrderLoadingId(orderId);
    setExecError(null);
    setTxModal({
      phase: "pending",
      action: "ORDER CANCEL",
      title: "Cancelling Flash Order",
      summary: `Fetching cancellable message for order ${shortAddress(orderId, 6, 4)}...`,
      venue: "Definitive Flash",
      orderId,
      tokenMint: tokenInput.trim() || undefined,
    });
    try {
      const detailRes = await fetch(
        `/api/flash/cancel?orderId=${encodeURIComponent(orderId)}&funder=${encodeURIComponent(walletAddress)}`,
        { cache: "no-store" }
      );
      const detailJson = (await detailRes.json()) as {
        ok?: boolean;
        cancelMessage?: string | null;
        status?: string | null;
        error?: string;
      };
      if (!detailRes.ok || !detailJson.ok || !detailJson.cancelMessage) {
        throw new Error(detailJson.error || "Order has no cancellable message right now.");
      }
      setTxModal((prev) =>
        prev
          ? {
              ...prev,
              title: "Confirm Cancel Signature",
              summary: "Sign Flash cancellation message in your connected wallet...",
            }
          : prev
      );
      const sigBytes = await activeSigner.signMessage(
        new TextEncoder().encode(detailJson.cancelMessage)
      );
      const userSignature = bs58.encode(sigBytes);
      const cancelRes = await fetch("/api/flash/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          cancelMessage: detailJson.cancelMessage,
          userSignature,
        }),
      });
      const cancelJson = (await cancelRes.json()) as { ok?: boolean; error?: string };
      if (!cancelRes.ok || !cancelJson.ok) {
        throw new Error(cancelJson.error || "Flash order cancel failed.");
      }
      setExecMessage(null);
      setTxModal({
        phase: "success",
        action: "ORDER CANCELLED",
        title: "Flash Order Cancelled",
        summary: "Open limit order cancelled cleanly on Definitive Flash.",
        venue: "Definitive Flash",
        orderId,
        tokenMint: tokenInput.trim() || undefined,
      });
      await refreshOrders(walletAddress);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Cancel order failed";
      setTxModal({
        phase: "error",
        action: "ORDER CANCEL",
        title: "Cancellation Failed",
        summary: msg,
        venue: "Definitive Flash",
        orderId,
      });
    } finally {
      setCancelOrderLoadingId(null);
    }
  }

  async function revokeApproval(item: DelegatedAccountItem) {
    if (!walletAddress || !activeSigner || walletKind === "telegram") return;
    if (!activeSigner.signAndSendTransaction) {
      setRevokeStatus("Connect a Solana browser wallet to sign revoke tx.");
      return;
    }
    setRevokeStatus(null);
    setTxModal({
      phase: "pending",
      action: "SPL REVOKE",
      title: "Preparing Allowance Revoke",
      summary: `Building SPL revoke transaction for ${shortAddress(item.tokenAccount, 6, 4)}...`,
      venue: "Solana SPL Token",
      tokenMint: item.mint,
    });
    try {
      const res = await fetch("/api/flash/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: walletAddress,
          tokenAccount: item.tokenAccount,
          programId: item.programId,
        }),
      });
      const json = (await res.json()) as { transaction?: string; error?: string };
      if (!res.ok || !json.transaction) {
        throw new Error(json.error || "Could not build revoke tx");
      }
      setTxModal((prev) =>
        prev
          ? {
              ...prev,
              title: "Approve Revoke in Wallet",
              summary: "Confirm SPL delegation revoke transaction in your wallet...",
            }
          : prev
      );
      const tx = VersionedTransaction.deserialize(base64ToBytes(json.transaction));
      const sig = await activeSigner.signAndSendTransaction(tx);
      setTxModal({
        phase: "success",
        action: "SPL REVOKE",
        title: "Token Delegation Revoked",
        summary: "On-chain Definitive Flash token allowance cleared cleanly.",
        venue: "Solana SPL Token",
        txSignature: sig,
        tokenMint: item.mint,
      });
      await refreshDelegations(walletAddress);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Revoke failed";
      setTxModal({
        phase: "error",
        action: "SPL REVOKE",
        title: "Revoke Failed",
        summary: msg,
        venue: "Solana SPL Token",
        tokenMint: item.mint,
      });
    }
  }

  const parsedLimitUsd =
    orderType === "limit" && Number(limitPriceInput) > 0 ? Number(limitPriceInput) : null;

  const chg24 = gateResult?.priceChange24hPct ?? null;

  return (
    <div className="space-y-0 overflow-hidden rounded-lg border border-[#1d2636] bg-[#06080c] pb-28 lg:pb-0">
      {/* TOP TERMINAL BAR: Market Switcher + Telemetry Ribbon + Kill Switch + Wallet Status */}
      <div className="border-b border-[#1d2636] bg-[#0b0f16] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Asset Identity */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#2b374d] bg-[#06080c] font-mono text-sm font-bold text-[#f97316]">
              {gateResult?.symbol ? gateResult.symbol.slice(0, 3) : "SOL"}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-[#f4f5f7] sm:text-lg">
                  {gateResult ? `${gateResult.symbol} / SOL` : "Solana Execution Terminal"}
                </h1>
                {gateResult && (
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${
                      gateResult.verdictStatus === "UNLOCKED"
                        ? "border-[#22c55e]/60 bg-[#22c55e]/15 text-[#86efac]"
                        : gateResult.verdictStatus === "SIZE_DOWN"
                        ? "border-[#f59e0b]/60 bg-[#f59e0b]/15 text-[#fcd34d]"
                        : "border-[#ef4444]/60 bg-[#ef4444]/15 text-[#fca5a5]"
                    }`}
                  >
                    GATE {gateResult.verdictStatus}
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#8c98ad]">
                <span className="truncate">{gateResult?.name || "Loading pool..."}</span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(tokenInput.trim());
                      setCopiedMint(true);
                      setTimeout(() => setCopiedMint(false), 1200);
                    } catch {}
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[#1d2636] bg-[#06080c] px-1.5 py-0.5 text-[10px] text-[#a1adbf] hover:border-[#f97316]"
                >
                  <span>{shortAddress(tokenInput.trim(), 5, 4)}</span>
                  <CopyIcon className="h-3 w-3" />
                  {copiedMint && <span className="text-[#22c55e]">Copied</span>}
                </button>
                <a
                  href={orbTokenUrl(tokenInput.trim())}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded border border-[#2b374d] bg-[#06080c] px-1.5 py-0.5 text-[10px] text-[#93c5fd] hover:border-[#0052FF] hover:underline"
                >
                  <span>Orb</span>
                  <ExternalLinkIcon className="h-2.5 w-2.5" />
                </a>
              </div>
            </div>
          </div>

          {/* Live Pool Telemetry Metrics */}
          <div className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-6 font-mono tabular-nums">
            <div>
              <div className="text-[10px] text-[#8c98ad]">Spot</div>
              <div className="text-xs sm:text-sm font-bold text-[#f4f5f7]">
                {formatPriceUsd(gateResult?.priceUsd ?? null)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#8c98ad]">24h</div>
              <div
                className={`text-xs sm:text-sm font-bold ${
                  chg24 === null
                    ? "text-[#8c98ad]"
                    : chg24 >= 0
                    ? "text-[#22c55e]"
                    : "text-[#ef4444]"
                }`}
              >
                {chg24 === null ? "--" : `${chg24 >= 0 ? "+" : ""}${chg24.toFixed(2)}%`}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#8c98ad]">Vol 24h</div>
              <div className="text-xs sm:text-sm font-bold text-[#f4f5f7]">
                {formatCompactUsd(gateResult?.volume24hUsd ?? null)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#8c98ad]">Reserve</div>
              <div className="text-xs sm:text-sm font-bold text-[#f97316]">
                {formatCompactUsd(gateResult?.poolLiquidity ?? null)}
              </div>
            </div>
            <div className="hidden md:block">
              <div className="text-[10px] text-[#8c98ad]">24h Trades</div>
              <div className="text-sm font-bold text-[#f4f5f7]">
                {gateResult?.buys24h != null || gateResult?.sells24h != null
                  ? `${gateResult.buys24h ?? 0}B / ${gateResult.sells24h ?? 0}S`
                  : "--"}
              </div>
            </div>
          </div>

          {/* Terminal Status Pill, Live 15s Pulse & Kill Switch */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 font-mono text-xs">
            <button
              type="button"
              onClick={() => setLivePulse((v) => !v)}
              title="Toggle 15s live pool and order auto-sync"
              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                livePulse
                  ? "border-[#0052FF]/60 bg-[#0052FF]/15 text-[#93c5fd]"
                  : "border-[#1d2636] bg-[#06080c] text-[#8c98ad]"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  livePulse ? "bg-[#22c55e] animate-pulse" : "bg-[#64748b]"
                }`}
              />
              <span>{livePulse ? "LIVE 15s" : "PAUSED"}</span>
            </button>
            <button
              type="button"
              onClick={() => setUserKillSwitch((v) => !v)}
              className={`min-h-[34px] rounded border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                effectiveKillSwitch
                  ? "border-[#ef4444] bg-[#ef4444] text-[#f4f5f7]"
                  : "border-[#22c55e]/60 bg-[#22c55e]/15 text-[#86efac]"
              }`}
            >
              {effectiveKillSwitch ? "HALTED" : "ARMED"}
            </button>
            {walletAddress ? (
              <div className="flex items-center gap-1.5 rounded border border-[#2b374d] bg-[#06080c] px-2.5 py-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setWalletSwitchMode(false);
                    setWalletModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 hover:text-[#f97316]"
                  title="Open user account"
                >
                  <span className="h-2 w-2 rounded-full bg-[#22c55e]" />
                  <span className="font-bold text-[#f4f5f7]">
                    {shortAddress(walletAddress, 4, 4)}
                  </span>
                  <span className="text-[#8c98ad]">({tgIdentity || walletKind})</span>
                </button>
                <button
                  type="button"
                  onClick={disconnectWallet}
                  className="ml-1 text-[#fca5a5] hover:underline"
                >
                  Disconnect
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className="min-h-[34px] rounded border border-[#f97316]/60 bg-[#f97316]/15 px-3 py-1 text-[11px] font-bold text-[#fb923c] transition-colors hover:bg-[#f97316] hover:text-[#06080c]"
              >
                Connect Wallet
              </button>
            )}
          </div>
        </div>

        {/* Single-Line Market Switcher + Inline Multi-Source Token Search */}
        <div className="mt-2.5 space-y-2 border-t border-[#1d2636] pt-2 font-mono text-[11px]">
          <div className="relative flex items-center justify-between gap-2">
            <div className="flex flex-1 min-w-0 items-center gap-1.5 overflow-x-auto pr-6 corvo-no-scrollbar whitespace-nowrap">
              <span className="shrink-0 text-[#8c98ad]">Markets:</span>
              {pairPicks.map((c) => {
                const active = tokenInput.trim() === c.token;
                return (
                  <button
                    key={c.token}
                    type="button"
                    onClick={() => {
                      setTokenInput(c.token);
                      setSearchOpen(false);
                      runGate(c.token, Number(sizeInput || 100));
                    }}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded border px-2.5 py-1 transition-colors ${
                      active
                        ? "border-[#f97316] bg-[#f97316]/15 font-bold text-[#fb923c]"
                        : "border-[#1d2636] bg-[#06080c] text-[#a1adbf] hover:border-[#2b374d] hover:text-[#f4f5f7]"
                    }`}
                  >
                    <span>{c.symbol}</span>
                    {c.liquidityUsd > 0 && (
                      <span className="text-[10px] text-[#8c98ad]">
                        {formatCompactUsd(c.liquidityUsd)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search SOL tokens live from Definitive Flash + CoinGecko */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runTokenSearch(searchQuery);
            }}
            className="flex flex-row items-center gap-1.5"
          >
            <div className="relative flex-1 min-w-0">
              <SearchIcon className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8c98ad]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search any SOL token (symbol or mint)..."
                aria-label="Search Solana tokens across Definitive Flash and CoinGecko"
                className="w-full rounded border border-[#1d2636] bg-[#06080c] py-1.5 pl-8 pr-2.5 text-xs text-[#f4f5f7] placeholder:text-[#7c899e] focus:border-[#f97316] focus:outline-none"
              />
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="submit"
                disabled={searchLoading}
                className="rounded border border-[#2b374d] bg-[#06080c] px-2.5 sm:px-3 py-1.5 font-semibold text-[#f4f5f7] hover:border-[#f97316] disabled:opacity-50"
              >
                <span className="sm:hidden">{searchLoading ? "..." : "Search"}</span>
                <span className="hidden sm:inline">
                  {searchLoading ? "Searching..." : "Search All Sources"}
                </span>
              </button>
              {searchOpen && (
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  className="rounded border border-[#1d2636] bg-[#06080c] px-2 py-1.5 text-[#8c98ad] hover:text-[#f4f5f7]"
                >
                  Close
                </button>
              )}
            </div>
          </form>

          {searchOpen && (
            <div className="max-h-64 overflow-y-auto rounded border border-[#2b374d] bg-[#06080c] p-2">
              {searchLoading ? (
                <div className="p-3 text-center text-[#8c98ad]">
                  Querying Definitive Flash and CoinGecko Onchain...
                </div>
              ) : searchResults.length === 0 ? (
                <div className="p-3 text-center text-[#8c98ad]">
                  No Solana tokens matched &quot;{searchQuery}&quot;. Try another symbol or paste an exact mint.
                </div>
              ) : (
                <div className="divide-y divide-[#1d2636]">
                  {searchResults.map((tok) => (
                    <div
                      key={tok.mint}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 transition-colors hover:bg-[#0b0f16]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setTokenInput(tok.mint);
                          setSearchOpen(false);
                          runGate(tok.mint, Number(sizeInput || 100));
                        }}
                        className="flex flex-1 min-w-0 flex-wrap items-center justify-between gap-2 text-left"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-[#f4f5f7]">{tok.symbol}</span>
                            <span className="truncate text-[#8c98ad]">{tok.name}</span>
                            {tok.flashRoutable && (
                              <span className="rounded border border-[#f97316]/50 bg-[#f97316]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#fb923c]">
                                FLASH
                              </span>
                            )}
                            {tok.coingeckoIndexed && (
                              <span className="rounded border border-[#22c55e]/50 bg-[#22c55e]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#86efac]">
                                COINGECKO
                              </span>
                            )}
                            {tok.riskFlagged && (
                              <span className="rounded border border-[#ef4444]/60 bg-[#ef4444]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#fca5a5]">
                                RISK FLAG
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[10px] text-[#8c98ad] tabular-nums">
                            {shortAddress(tok.mint, 6, 4)}, Holders{" "}
                            {tok.holders != null ? tok.holders.toLocaleString("en-US") : "--"}, MCap{" "}
                            {formatCompactUsd(tok.marketCapUsd)}
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="font-bold text-[#f4f5f7]">
                            {formatPriceUsd(tok.priceUsd)}
                          </div>
                          <div className="text-[10px] text-[#8c98ad]">
                            Liq {formatCompactUsd(tok.liquidityUsd)}, Vol{" "}
                            {formatCompactUsd(tok.volume24hUsd)}
                          </div>
                        </div>
                      </button>
                      <a
                        href={orbTokenUrl(tok.mint)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-0.5 rounded border border-[#2b374d] bg-[#06080c] px-2 py-1 text-[10px] font-semibold text-[#93c5fd] hover:border-[#0052FF]"
                        title="Open token on Orb"
                      >
                        <span>Orb</span>
                        <ExternalLinkIcon className="h-2.5 w-2.5" />
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* MOBILE DESK SWITCHER (< lg): Keeps Order Ticket on Screen 1 without stacking */}
      <div className="lg:hidden border-b border-[#1d2636] bg-[#06080c] px-3 py-1.5 font-mono text-[11px]">
        <div className="grid grid-cols-3 gap-1 rounded-md border border-[#1d2636] bg-[#0b0f16] p-1">
          <button
            type="button"
            onClick={() => setMobilePane("trade")}
            className={`min-h-[34px] rounded py-1 font-bold transition-colors ${
              mobilePane === "trade"
                ? "bg-[#f97316] text-[#06080c]"
                : "text-[#a1adbf] hover:text-[#f4f5f7]"
            }`}
          >
            Trade Ticket
          </button>
          <button
            type="button"
            onClick={() => setMobilePane("chart")}
            className={`min-h-[34px] rounded py-1 font-bold transition-colors ${
              mobilePane === "chart"
                ? "bg-[#f97316] text-[#06080c]"
                : "text-[#a1adbf] hover:text-[#f4f5f7]"
            }`}
          >
            Chart &amp; Gate
          </button>
          <button
            type="button"
            onClick={() => setMobilePane("ledger")}
            className={`min-h-[34px] rounded py-1 font-bold transition-colors ${
              mobilePane === "ledger"
                ? "bg-[#f97316] text-[#06080c]"
                : "text-[#a1adbf] hover:text-[#f4f5f7]"
            }`}
          >
            Ledger ({visibleOrders.length})
          </button>
        </div>
      </div>

      {/* MAIN WORKBENCH: Left Chart/Gate/Ledger (8 cols) | Right Sticky Execution Ticket (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT WORKSTATION */}
        <div
          className={`min-w-0 border-b border-[#1d2636] lg:col-span-8 lg:border-b-0 lg:border-r ${
            mobilePane === "trade" ? "hidden lg:block" : "block"
          }`}
        >
          <div className={mobilePane === "ledger" ? "hidden lg:block" : "block pb-24 lg:pb-0"}>
            <PoolTerminalChart
              candles={chartCandles}
              loading={chartLoading}
              timeframe={chartTf}
              onTimeframeChange={handleTimeframeChange}
              onRefresh={() => gateResult?.pool && loadPoolTelemetry(gateResult.pool, chartTf)}
              spotPriceUsd={gateResult?.priceUsd ?? null}
              limitPriceUsd={parsedLimitUsd}
              poolName={gateResult?.poolName ?? null}
            />

            {/* Compact 7-Rule Risk Gate Matrix */}
            <div className="border-b border-[#1d2636] bg-[#0b0f16] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-mono text-xs">
                {gateResult?.pass ? (
                  <CheckCircleIcon className="h-4 w-4 text-[#22c55e]" />
                ) : (
                  <AlertTriangleIcon className="h-4 w-4 text-[#ef4444]" />
                )}
                <span className="font-bold text-[#f4f5f7]">
                  Pre-Trade Risk Gate
                </span>
                <span className="text-[#8c98ad]">
                  {gateLoading
                    ? "Validating CoinGecko rules..."
                    : gateResult?.pass && gateResult.verdictStatus === "SIZE_DOWN"
                    ? `${gateResult.checks.length} of ${gateResult.checks.length} checks passed. ${gateResult.quoteCheck?.gapBps != null ? `Route is ${gateResult.quoteCheck.gapBps} bps above CoinGecko, size down` : "Size down"}`
                    : gateResult?.pass
                    ? `All ${gateResult.checks.length} CoinGecko checks passed`
                    : gateResult
                    ? `Blocked on ${gateResult.failed.join(", ")}`
                    : "Enter a token mint"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {gateResult?.solanaSecurity?.checked && (
                  <span
                    title={`Verified via Solana RPC (${gateResult.solanaSecurity.endpointLabel})`}
                    className={`inline-flex min-h-[28px] items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${
                      gateResult.solanaSecurity.permanentDelegate || gateResult.solanaSecurity.nonTransferable
                        ? "border-[#ef4444]/60 bg-[#ef4444]/15 text-[#fca5a5]"
                        : "border-[#22c55e]/40 bg-[#22c55e]/10 text-[#86efac]"
                    }`}
                  >
                    {gateResult.solanaSecurity.isToken2022
                      ? gateResult.solanaSecurity.permanentDelegate
                        ? "Token-2022: Delegate Risk"
                        : gateResult.solanaSecurity.nonTransferable
                        ? "Token-2022: Non-Transferable"
                        : "Token-2022 Clean"
                      : "SPL Token Clean"}
                  </span>
                )}
                {gateResult?.exitCheck?.available && (
                  <span
                    title={gateResult.exitCheck.note}
                    className={`inline-flex min-h-[28px] items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                      gateResult.exitCheck.sellable
                        ? "border-[#0052FF]/50 bg-[#0052FF]/15 text-[#93c5fd]"
                        : "border-[#ef4444]/60 bg-[#ef4444]/15 text-[#fca5a5]"
                    }`}
                  >
                    {gateResult.exitCheck.sellable
                      ? `Exit OK${gateResult.exitCheck.roundTripLossBps !== null ? ` · ${gateResult.exitCheck.roundTripLossBps} bps RT` : ""}`
                      : "Exit Blocked"}
                  </span>
                )}
                {gateResult?.token && (
                  <button
                    type="button"
                    onClick={() => {
                      const actionUrl = `https://corvoflash.xyz/api/actions/gate?token=${encodeURIComponent(gateResult.token)}&size=${encodeURIComponent(sizeInput || "50")}`;
                      const blinkUrl = `https://dial.to/?action=solana-action:${encodeURIComponent(actionUrl)}`;
                      navigator.clipboard?.writeText(blinkUrl).catch(() => {});
                      setCopiedBlink(true);
                      setTimeout(() => setCopiedBlink(false), 2200);
                    }}
                    title="Copy Solana Action / Dialect Blink URL for this gated pool"
                    className="inline-flex min-h-[28px] items-center gap-1 rounded border border-[#0052FF]/50 bg-[#06080c] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#93c5fd] hover:border-[#f97316] hover:text-[#fb923c]"
                  >
                    <span>{copiedBlink ? "Blink Copied" : "Copy Blink"}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setGateProofOpen((v) => !v)}
                  aria-expanded={gateProofOpen}
                  className="inline-flex min-h-[28px] items-center rounded border border-[#2b374d] bg-[#06080c] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#fb923c] hover:border-[#f97316]"
                >
                  {gateProofOpen ? "Hide Gate Proof" : "Gate Proof & Holders"}
                </button>
                <Link
                  href={
                    gateResult?.pool
                      ? `/audit?tab=fill&pool=${encodeURIComponent(gateResult.pool)}`
                      : "/audit?tab=fill"
                  }
                  className="inline-flex min-h-[28px] items-center px-1.5 font-mono text-[11px] text-[#93c5fd] hover:underline"
                >
                  1s Fill Grader
                </Link>
              </div>
            </div>

            {gateError && (
              <p className="mt-2 font-mono text-xs text-[#fca5a5]">{gateError}</p>
            )}

            {gateResult && gateResult.checks.length > 0 && (
              <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4 xl:grid-cols-7 font-mono text-[11px]">
                {gateResult.checks.map((chk) => (
                  <div
                    key={chk.id}
                    className={`rounded border px-2 py-1.5 ${
                      chk.pass
                        ? "border-[#22c55e]/35 bg-[#06080c] text-[#f4f5f7]"
                        : "border-[#ef4444]/50 bg-[#ef4444]/10 text-[#fca5a5]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] text-[#8c98ad]">
                      <span className="truncate">{SHORT_GATE_LABELS[chk.id] ?? chk.id.replace(/_/g, " ")}</span>
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          chk.pass ? "bg-[#22c55e]" : "bg-[#ef4444]"
                        }`}
                      />
                    </div>
                    <div className="mt-0.5 truncate font-bold tabular-nums">
                      {formatGateCheckValue(chk.id, chk.value)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <AnimatePresence initial={false}>
            {gateProofOpen && gateResult && (
              <motion.div
                key="gate-proof-drawer"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className="mt-3 space-y-3 overflow-hidden border-t border-[#1d2636] pt-3"
              >
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                  <div className="overflow-x-auto rounded border border-[#1d2636] bg-[#06080c] lg:col-span-7">
                    <table className="w-full text-left font-mono text-[11px]">
                      <thead className="border-b border-[#1d2636] text-[10px] uppercase text-[#7c899e]">
                        <tr>
                          <th className="px-2.5 py-2">Rule</th>
                          <th className="px-2.5 py-2">Status</th>
                          <th className="px-2.5 py-2">Value</th>
                          <th className="px-2.5 py-2">Limit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1d2636] tabular-nums">
                        {gateResult.checks.map((c) => (
                          <tr key={c.id}>
                            <td className="px-2.5 py-1.5 font-sans text-[#f4f5f7]">{c.label}</td>
                            <td className="px-2.5 py-1.5">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                                  c.pass
                                    ? "border-[#22c55e]/50 bg-[#22c55e]/15 text-[#86efac]"
                                    : "border-[#ef4444]/60 bg-[#ef4444]/15 text-[#fca5a5]"
                                }`}
                              >
                                {c.pass ? "PASS" : "FAIL"}
                              </span>
                            </td>
                            <td className="px-2.5 py-1.5 text-[#f4f5f7]">
                              {formatGateCheckValue(c.id, c.value)}
                            </td>
                            <td className="px-2.5 py-1.5 text-[#7c899e]">
                              {formatGateCheckValue(c.id, c.limit)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="rounded border border-[#1d2636] bg-[#06080c] p-3 lg:col-span-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold uppercase text-[#93c5fd]">
                        Top Holders (Ex-Pool {gateResult.top10ExPoolPct !== null ? `${gateResult.top10ExPoolPct.toFixed(1)}%` : "--"})
                      </span>
                      {gateResult.poolUrl && (
                        <a
                          href={gateResult.poolUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[28px] items-center gap-1 px-1 font-mono text-[10px] text-[#93c5fd] hover:underline"
                        >
                          <span>GeckoTerminal</span>
                          <ExternalLinkIcon className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                    {gateResult.topHolders.length === 0 ? (
                      <p className="mt-2 font-mono text-[11px] text-[#7c899e]">
                        Top holder breakdown unavailable for this mint.
                      </p>
                    ) : (
                      <div className="mt-2 space-y-1.5 font-mono text-[11px] tabular-nums">
                        {gateResult.topHolders.slice(0, 6).map((h, i) => (
                          <div key={`${h.address}-${i}`} className="flex items-center justify-between gap-2">
                            <a
                              href={orbAddressUrl(h.address)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="truncate text-[#a1adbf] hover:text-[#93c5fd] hover:underline"
                            >
                              {shortAddress(h.address, 5, 4)}
                              {h.isPool && (
                                <span className="ml-1.5 rounded border border-[#0052FF]/50 bg-[#0052FF]/15 px-1 text-[9px] text-[#93c5fd]">
                                  POOL
                                </span>
                              )}
                            </a>
                            <span className="font-bold text-[#f4f5f7]">{h.percentage.toFixed(2)}%</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <DeskBrainPanel
                  mode="gate"
                  subject={gateResult.symbol}
                  facts={{
                    token: gateResult.token,
                    verdictStatus: gateResult.verdictStatus,
                    sizeUsd: gateResult.sizeUsd,
                    poolLiquidity: gateResult.poolLiquidity,
                    top10ExPoolPct: gateResult.top10ExPoolPct,
                    failedRules: gateResult.failed,
                    quoteGapBps: gateResult.quoteCheck.gapBps,
                  }}
                />
              </motion.div>
            )}
            </AnimatePresence>
            </div>
          </div>

          {/* Bottom Tabbed Terminal Ledger */}
          <div className={`bg-[#06080c] ${mobilePane === "chart" ? "hidden lg:block" : "block"}`}>
            <div className="flex items-center justify-between gap-2 border-b border-[#1d2636] bg-[#0b0f16] px-3 sm:px-4 py-2 font-mono text-xs">
              <div className="flex flex-1 min-w-0 flex-nowrap lg:flex-wrap items-center gap-1 overflow-x-auto corvo-no-scrollbar whitespace-nowrap">
                {(
                  [
                    { id: "orders", label: `Orders (${visibleOrders.length})` },
                    { id: "portfolio", label: `Portfolio` },
                    { id: "deposit", label: `Deposit` },
                    { id: "card", label: `PnL Card` },
                    { id: "tape", label: `Pool Tape (${poolTrades.length})` },
                    { id: "approvals", label: `Approvals (${delegations.length})` },
                    { id: "fills", label: `Graded Fills (${recentFills.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      if (tab.id === "portfolio" && walletAddress && portfolioHoldings.length === 0) {
                        refreshPortfolio(walletAddress);
                      }
                    }}
                    className={`shrink-0 rounded px-2.5 py-1.5 font-semibold transition-colors ${
                      activeTab === tab.id
                        ? "bg-[#f97316] text-[#06080c]"
                        : "text-[#a1adbf] hover:bg-[#111824] hover:text-[#f4f5f7]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  refreshOrders(walletAddress);
                  if (walletAddress) {
                    refreshDelegations(walletAddress);
                    refreshPortfolio(walletAddress);
                  }
                  if (gateResult?.pool) loadPoolTelemetry(gateResult.pool, chartTf);
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded border border-[#1d2636] bg-[#06080c] px-2.5 py-1 text-[11px] text-[#a1adbf] hover:border-[#f97316]"
              >
                <RefreshIcon className="h-3 w-3" />
                <span>Sync</span>
              </button>
            </div>

            <div className="min-h-[240px] lg:max-h-[420px] lg:overflow-y-auto overflow-x-auto p-3.5 font-mono text-xs">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                >
              {activeTab === "orders" && (
                <div className="space-y-4">
                  {flashOrders.length > 0 && (
                    <div className="space-y-1.5 rounded border border-[#1d2636] bg-[#0b0f16] p-2.5">
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase text-[#f97316]">
                        <span>Live Definitive Flash Book ({flashOrders.length})</span>
                        <span className="text-[#8c98ad]">15s auto-sync</span>
                      </div>
                      <div className="divide-y divide-[#1d2636]">
                        {flashOrders.slice(0, 6).map((fo, idx) => {
                          const fid = String(fo.orderId || fo.id || "");
                          const st = String(fo.status || fo.state || "open");
                          const stLower = st.toLowerCase();
                          const canCancel =
                            Boolean(fid) &&
                            (stLower.includes("open") ||
                              stLower.includes("pending") ||
                              stLower.includes("active"));
                          const txHash =
                            typeof fo.txHash === "string"
                              ? fo.txHash
                              : typeof fo.transactionHash === "string"
                              ? fo.transactionHash
                              : "";
                          return (
                            <div
                              key={fid || `fo-${idx}`}
                              className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[11px]"
                            >
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-[#f4f5f7]">
                                  {String(fo.orderType || fo.type || "flash").toUpperCase()}
                                </span>
                                <span className="text-[#8c98ad]">
                                  {fid ? shortAddress(fid, 6, 4) : "order"}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="rounded border border-[#2b374d] bg-[#06080c] px-1.5 py-0.5 text-[10px] text-[#86efac]">
                                  {st}
                                </span>
                                {txHash && (
                                  <a
                                    href={orbTxUrl(txHash)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#93c5fd] hover:underline"
                                  >
                                    Orb Tx
                                  </a>
                                )}
                                {canCancel && (
                                  <button
                                    type="button"
                                    disabled={cancelOrderLoadingId === fid}
                                    onClick={() => cancelOpenFlashOrder(fid)}
                                    className="rounded border border-[#ef4444]/60 bg-[#ef4444]/15 px-2 py-0.5 text-[10px] font-bold text-[#fca5a5] hover:bg-[#ef4444] hover:text-[#f4f5f7] disabled:opacity-50"
                                  >
                                    {cancelOrderLoadingId === fid ? "Cancelling..." : "Cancel"}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {visibleOrders.length === 0 ? (
                    <div className="flex flex-col sm:flex-row items-center gap-4 rounded-lg border border-[#1d2636] bg-[#0b0f16]/80 p-3.5 text-center sm:text-left">
                      <Premium3DStage
                        src="/illustrations/hero-ledger.webp"
                        alt="Obsidian Flash execution ledger telemetry cube"
                        badge="BOOK"
                        accent="orange"
                        compact
                        className="w-full max-w-[200px] shrink-0"
                      />
                      <div className="space-y-1 text-[#8c98ad]">
                        <div className="font-bold text-[#f4f5f7]">
                          No submitted Flash, Jupiter, or Paper orders recorded yet.
                        </div>
                        <p className="text-[11px] leading-relaxed">
                          Request a dual-venue route quote in the ticket to sign a swap, post a Definitive Flash limit order, or run an instant paper fill.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="overflow-x-auto -mx-2 px-2">
                    <table className="w-full min-w-[460px] text-left">
                      <thead className="border-b border-[#1d2636] text-[10px] uppercase text-[#8c98ad]">
                        <tr>
                          <th className="px-2 py-2">Pair</th>
                          <th className="px-2 py-2">Venue</th>
                          <th className="px-2 py-2 text-right">Size</th>
                          <th className="px-2 py-2">Status</th>
                          <th className="px-2 py-2 text-right">Links</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1d2636] tabular-nums">
                        {visibleOrders.map((ord) => (
                          <tr key={ord.id} className="hover:bg-[#0b0f16]">
                            <td className="px-2 py-2 font-bold text-[#f4f5f7]">
                              <span
                                className={`mr-1.5 uppercase ${
                                  ord.side === "sell" ? "text-[#fca5a5]" : "text-[#86efac]"
                                }`}
                              >
                                {ord.side}
                              </span>
                              {ord.symbol} ({ord.orderType})
                            </td>
                            <td className="px-2 py-2 text-[#a1adbf]">{ord.venue}</td>
                            <td className="px-2 py-2 text-right text-[#f97316]">
                              ${ord.sizeUsd.toFixed(0)}
                            </td>
                            <td className="px-2 py-2 text-[#86efac]">{ord.status}</td>
                            <td className="px-2 py-2 text-right">
                              {ord.signature ? (
                                <span className="inline-flex items-center gap-2">
                                  <a
                                    href={orbTxUrl(ord.signature)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#93c5fd] hover:underline"
                                  >
                                    Orb Tx
                                  </a>
                                  <a
                                    href={orbTokenUrl(ord.token)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#8c98ad] hover:text-[#93c5fd] hover:underline"
                                  >
                                    Orb
                                  </a>
                                  <Link
                                    href={`/audit?tab=fill&sig=${encodeURIComponent(ord.signature)}`}
                                    className="text-[#f97316] hover:underline"
                                  >
                                    Grade
                                  </Link>
                                </span>
                              ) : ord.orderId ? (
                                <span className="inline-flex items-center gap-2">
                                  <a
                                    href={orbTokenUrl(ord.token)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#93c5fd] hover:underline"
                                  >
                                    Orb
                                  </a>
                                  <span className="text-[#8c98ad]">
                                    {shortAddress(ord.orderId, 5, 4)}
                                  </span>
                                  {ord.venue === "definitive-flash" &&
                                    ord.orderType === "limit" &&
                                    ord.status === "submitted" && (
                                      <button
                                        type="button"
                                        disabled={cancelOrderLoadingId === ord.orderId}
                                        onClick={() => cancelOpenFlashOrder(ord.orderId!)}
                                        className="rounded border border-[#ef4444]/60 bg-[#ef4444]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#fca5a5] hover:bg-[#ef4444] hover:text-[#f4f5f7] disabled:opacity-50"
                                      >
                                        {cancelOrderLoadingId === ord.orderId ? "..." : "Cancel"}
                                      </button>
                                    )}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-2 text-[#8c98ad]">
                                  <a
                                    href={orbTokenUrl(ord.token)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#93c5fd] hover:underline"
                                  >
                                    Orb
                                  </a>
                                  <span>{formatDateTimeUtc(ord.createdAt)}</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "tape" && (
                poolTrades.length === 0 ? (
                  <div className="flex flex-col sm:flex-row items-center gap-4 rounded-lg border border-[#1d2636] bg-[#0b0f16]/80 p-3.5 text-center sm:text-left">
                    <Premium3DStage
                      src="/illustrations/gate-vault.webp"
                      alt="Obsidian Solana risk gate and pool tape vault"
                      badge="TAPE"
                      accent="blue"
                      compact
                      className="w-full max-w-[200px] shrink-0"
                    />
                    <div className="space-y-1 text-[#8c98ad]">
                      <div className="font-bold text-[#f4f5f7]">
                        No live pool swaps fetched yet for this market.
                      </div>
                      <p className="text-[11px] leading-relaxed">
                        Load an active Solana token mint or tap Sync to inspect recent on-chain executions and grade fills directly on Orb.
                      </p>
                    </div>
                  </div>
                ) : (
                  <table className="w-full text-left">
                    <thead className="border-b border-[#1d2636] text-[10px] uppercase text-[#8c98ad]">
                      <tr>
                        <th className="px-2 py-2">Side</th>
                        <th className="px-2 py-2 text-right">Price</th>
                        <th className="px-2 py-2 text-right">Size USD</th>
                        <th className="px-2 py-2">Signature</th>
                        <th className="px-2 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1d2636] tabular-nums">
                      {poolTrades.map((tr) => (
                        <tr key={tr.signature} className="hover:bg-[#0b0f16]">
                          <td className="px-2 py-2">
                            <span
                              className={`font-bold uppercase ${
                                tr.kind === "buy" ? "text-[#22c55e]" : "text-[#ef4444]"
                              }`}
                            >
                              {tr.kind}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right text-[#f4f5f7]">
                            {formatPriceUsd(tr.priceUsd)}
                          </td>
                          <td className="px-2 py-2 text-right text-[#a1adbf]">
                            {formatCompactUsd(tr.volumeUsd)}
                          </td>
                          <td className="px-2 py-2 text-[#8c98ad]">
                            {shortAddress(tr.signature, 6, 5)}
                          </td>
                          <td className="px-2 py-2 text-right">
                            <span className="inline-flex items-center gap-2">
                              <a
                                href={orbTxUrl(tr.signature)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#93c5fd] hover:underline"
                              >
                                Orb Tx
                              </a>
                              <Link
                                href={`/audit?tab=fill&pool=${encodeURIComponent(
                                  gateResult?.pool || ""
                                )}&sig=${encodeURIComponent(tr.signature)}`}
                                className="text-[#f97316] hover:underline"
                              >
                                Grade Fill
                              </Link>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}

              {activeTab === "approvals" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[#a1adbf]">
                      <ShieldLockIcon className="h-4 w-4 text-[#f97316]" />
                      <span>
                        Definitive Flash SPL delegations never auto-expire; revoke any open token allowance in one tx.
                      </span>
                    </span>
                    {walletAddress && (
                      <button
                        type="button"
                        onClick={() => refreshDelegations(walletAddress)}
                        disabled={delegationsLoading}
                        className="rounded border border-[#2b374d] bg-[#0b0f16] px-2.5 py-1 text-[11px] text-[#f4f5f7] hover:border-[#f97316]"
                      >
                        {delegationsLoading ? "Scanning..." : "Scan Wallet"}
                      </button>
                    )}
                  </div>
                  {!walletAddress ? (
                    <div className="flex flex-col sm:flex-row items-center gap-4 rounded-lg border border-[#1d2636] bg-[#0b0f16]/80 p-3.5 text-center sm:text-left">
                      <Premium3DStage
                        src="/illustrations/gate-vault.webp"
                        alt="Obsidian SPL token approval vault guard"
                        badge="REVOKE"
                        accent="orange"
                        compact
                        className="w-full max-w-[200px] shrink-0"
                      />
                      <div className="space-y-2.5">
                        <p className="text-[11px] leading-relaxed text-[#a1adbf]">
{safety.tgAuthConfigured ? 'Connect a non-custodial Solana signer or Telegram session to scan active SPL delegations and revoke any open allowance in one transaction.' : 'Connect a non-custodial Solana signer to scan active SPL delegations and revoke any open allowance in one transaction.'}
                        </p>
                        <button
                          type="button"
                          onClick={() => setWalletModalOpen(true)}
                          className="inline-flex min-h-[36px] items-center rounded border border-[#f97316] bg-[#f97316] px-3.5 py-1.5 text-xs font-bold text-[#06080c] hover:opacity-90"
                        >
                          Connect Signer to Scan
                        </button>
                      </div>
                    </div>
                  ) : delegations.length === 0 ? (
                    <p className="rounded border border-[#22c55e]/40 bg-[#22c55e]/10 px-3 py-2 text-[#86efac]">
                      Zero active Definitive Flash token delegations on{" "}
                      {shortAddress(walletAddress, 5, 4)}.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {delegations.map((d) => (
                        <div
                          key={d.tokenAccount}
                          className="flex items-center justify-between gap-2 rounded border border-[#1d2636] bg-[#0b0f16] px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 truncate font-bold text-[#f4f5f7]">
                              <span>Mint {shortAddress(d.mint, 6, 4)}</span>
                              <a
                                href={orbTokenUrl(d.mint)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10px] font-normal text-[#93c5fd] hover:underline"
                              >
                                Orb Token
                              </a>
                              <a
                                href={orbAddressUrl(d.tokenAccount)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10px] font-normal text-[#8c98ad] hover:text-[#93c5fd] hover:underline"
                              >
                                Orb Account
                              </a>
                            </div>
                            <div className="text-[11px] text-[#8c98ad]">
                              Delegated: {d.delegatedAmountUi ?? d.delegatedAmountRaw}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => revokeApproval(d)}
                            className="shrink-0 rounded border border-[#ef4444]/60 bg-[#ef4444]/15 px-3 py-1 font-bold text-[#fca5a5] hover:bg-[#ef4444] hover:text-[#f4f5f7]"
                          >
                            Revoke
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {revokeStatus && <p className="text-[11px] text-[#a1adbf]">{revokeStatus}</p>}
                </div>
              )}

              {activeTab === "portfolio" && (
                <div className="space-y-3">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      refreshPortfolio(portfolioWalletInput || walletAddress || "");
                    }}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex flex-1 items-center gap-2 min-w-[220px]">
                      <input
                        type="text"
                        value={portfolioWalletInput || walletAddress || ""}
                        onChange={(e) => setPortfolioWalletInput(e.target.value)}
                        placeholder="Paste any Solana wallet address to inspect holdings..."
                        className="w-full rounded border border-[#2b374d] bg-[#0b0f16] px-2.5 py-1.5 text-xs text-[#f4f5f7] placeholder:text-[#7c899e] focus:border-[#f97316] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={portfolioLoading}
                        className="shrink-0 rounded border border-[#f97316] bg-[#f97316] px-3 py-1.5 font-bold text-[#06080c] hover:opacity-90 disabled:opacity-50"
                      >
                        {portfolioLoading ? "Loading..." : "Load Balances"}
                      </button>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="text-[#8c98ad]">
                        SOL <strong className="text-[#f4f5f7]">{portfolioNativeSol.toFixed(4)}</strong>
                      </span>
                      <span className="text-[#8c98ad]">
                        Total{" "}
                        <strong className="text-[#22c55e]">
                          ${portfolioTotalUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                        </strong>
                      </span>
                      {(portfolioWalletInput || walletAddress) && (
                        <a
                          href={orbAddressUrl(portfolioWalletInput || walletAddress)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-[#93c5fd] hover:underline"
                        >
                          <span>Orb Wallet</span>
                          <ExternalLinkIcon className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </form>

                  {portfolioError && (
                    <p className="text-[11px] text-[#fca5a5]">{portfolioError}</p>
                  )}

                  {portfolioHoldings.length === 0 ? (
                    <div className="flex flex-col sm:flex-row items-center gap-4 rounded-lg border border-[#1d2636] bg-[#0b0f16]/80 p-3.5 text-center sm:text-left">
                      <Premium3DStage
                        src="/illustrations/wallet-rank-3d.webp"
                        alt="Precision titanium wallet telemetry orb"
                        badge="WALLET"
                        accent="blue"
                        compact
                        className="w-full max-w-[200px] shrink-0"
                      />
                      <div className="space-y-1 text-[#8c98ad]">
                        <div className="font-bold text-[#f4f5f7]">
                          Sync On-Chain Solana RPC and Definitive Flash Holdings
                        </div>
                        <p className="text-[11px] leading-relaxed">
                          Connect your non-custodial signer or paste any Solana address above to audit balances and inspect assets on Orb.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <table className="w-full text-left">
                      <thead className="border-b border-[#1d2636] text-[10px] uppercase text-[#8c98ad]">
                        <tr>
                          <th className="px-2 py-2">Asset</th>
                          <th className="px-2 py-2 text-right">Balance</th>
                          <th className="px-2 py-2 text-right">USD Value</th>
                          <th className="px-2 py-2">Source</th>
                          <th className="px-2 py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1d2636] tabular-nums">
                        {portfolioHoldings.map((h) => (
                          <tr key={h.mint} className="hover:bg-[#0b0f16]">
                            <td className="px-2 py-2 font-bold text-[#f4f5f7]">
                              {h.symbol}
                              <span className="ml-1.5 text-[10px] font-normal text-[#8c98ad]">
                                {shortAddress(h.mint, 4, 4)}
                              </span>
                            </td>
                            <td className="px-2 py-2 text-right text-[#f4f5f7]">
                              {h.balance < 0.001
                                ? h.balance.toPrecision(3)
                                : h.balance.toLocaleString("en-US", { maximumFractionDigits: 4 })}
                            </td>
                            <td className="px-2 py-2 text-right text-[#22c55e]">
                              {h.usdValue != null ? `$${h.usdValue.toFixed(2)}` : "--"}
                            </td>
                            <td className="px-2 py-2 text-[#8c98ad]">{h.source}</td>
                            <td className="px-2 py-2 text-right">
                              <span className="inline-flex items-center gap-2">
                                <a
                                  href={orbTokenUrl(h.mint)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#93c5fd] hover:underline"
                                >
                                  Orb
                                </a>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTokenInput(h.mint);
                                    runGate(h.mint, Number(sizeInput || 100));
                                  }}
                                  className="text-[#f97316] hover:underline"
                                >
                                  Trade
                                </button>
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {activeTab === "deposit" && (
                walletAddress ? (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 items-center">
                    <div className="sm:col-span-4 flex flex-col items-center justify-center rounded border border-[#1d2636] bg-[#0b0f16] p-3">
                      <img
                        src={`/api/qr?address=${encodeURIComponent(walletAddress)}`}
                        alt={`Solana deposit QR code for ${walletAddress}`}
                        width={180}
                        height={180}
                        className="h-44 w-44 rounded"
                      />
                    </div>
                    <div className="sm:col-span-8 space-y-3">
                      <div>
                        <h3 className="text-sm font-bold text-[#f4f5f7]">
                          Fund Your Non-Custodial Solana Signer
                        </h3>
                        <p className="mt-1 text-[11px] leading-relaxed text-[#a1adbf]">
                          Transfer SOL or USDC on Solana Mainnet directly to your connected address. Corvo Flash never holds custody; keep at least 0.01 SOL for transaction fees and about 0.002 SOL rent for 1st-time token accounts.
                        </p>
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 rounded border border-[#2b374d] bg-[#0b0f16] px-3 py-2">
                          <span className="truncate font-bold text-[#f4f5f7]">
                            {walletAddress}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(walletAddress);
                                setCopiedDeposit(true);
                                setTimeout(() => setCopiedDeposit(false), 1400);
                              } catch {}
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-[#f97316] bg-[#f97316] px-2.5 py-1 text-[11px] font-bold text-[#06080c]"
                          >
                            <CopyIcon className="h-3 w-3" />
                            <span>{copiedDeposit ? "Copied" : "Copy Address"}</span>
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <a
                            href={orbAddressUrl(walletAddress)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-[#93c5fd] hover:underline"
                          >
                            <span>Verify address on Orb</span>
                            <ExternalLinkIcon className="h-3 w-3" />
                          </a>
                          <a
                            href={orbTokenUrl(tokenInput.trim())}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-[#8c98ad] hover:text-[#93c5fd] hover:underline"
                          >
                            <span>Inspect active token on Orb</span>
                            <ExternalLinkIcon className="h-3 w-3" />
                          </a>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row items-center gap-4 rounded-lg border border-[#1d2636] bg-[#0b0f16]/80 p-3.5 text-center sm:text-left">
                    <Premium3DStage
                      src="/illustrations/gate-vault.webp"
                      alt="Zero-custody Solana funding vault"
                      badge="VAULT"
                      caption="Zero-Custody Deposit"
                      accent="blue"
                      compact
                      className="w-full max-w-[200px] shrink-0"
                    />
                    <div className="space-y-2.5">
                      <div>
                        <h3 className="text-sm font-bold text-[#f4f5f7]">
                          Fund Your Non-Custodial Solana Signer
                        </h3>
                        <p className="mt-1 text-[11px] leading-relaxed text-[#a1adbf]">
                          {safety.tgAuthConfigured
                            ? "Connect Phantom, Solflare, Backpack, OKX, or Telegram Auth to generate your live Solana deposit QR code and copy-ready address. Keep 0.01 SOL for fees."
                            : "Connect Phantom, Solflare, Backpack, or OKX to generate your live Solana deposit QR code and copy-ready address. Keep 0.01 SOL for fees."}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setWalletModalOpen(true)}
                        className="inline-flex min-h-[38px] items-center rounded border border-[#f97316] bg-[#f97316] px-4 py-2 text-xs font-bold text-[#06080c] hover:opacity-90"
                      >
                        {safety.tgAuthConfigured ? "Connect Wallet or Telegram First" : "Connect Wallet First"}
                      </button>
                    </div>
                  </div>
                )
              )}

              {activeTab === "card" && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
                  <div className="lg:col-span-7 overflow-hidden rounded border border-[#1d2636] bg-[#0b0f16]">
                    <img
                      src={
                        cardMode === "pnl"
                          ? `/api/card?mode=pnl&symbol=${encodeURIComponent(
                              gateResult?.symbol || "SOL"
                            )}&pnlPct=${encodeURIComponent(
                              cardPnlPct
                            )}&sizeUsd=${encodeURIComponent(
                              sizeInput || "100"
                            )}&venue=${encodeURIComponent(quoteData?.venue || "definitive-flash")}`
                          : `/api/card?mode=grade&symbol=${encodeURIComponent(
                              gateResult?.symbol || "SOL"
                            )}&bps=${encodeURIComponent(cardBps)}&grade=${encodeURIComponent(
                              cardGrade
                            )}`
                      }
                      alt="Corvo Flash live shareable SVG card preview"
                      width={960}
                      height={540}
                      className="block h-auto w-full"
                    />
                  </div>
                  <div className="lg:col-span-5 space-y-3">
                    <div className="grid grid-cols-2 gap-1 rounded border border-[#1d2636] bg-[#0b0f16] p-1">
                      {(["pnl", "grade"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setCardMode(m)}
                          className={`rounded py-1 font-bold uppercase ${
                            cardMode === m
                              ? "bg-[#f97316] text-[#06080c]"
                              : "text-[#a1adbf]"
                          }`}
                        >
                          {m === "pnl" ? "PnL Card" : "Fill Grade Card"}
                        </button>
                      ))}
                    </div>
                    {cardMode === "pnl" ? (
                      <label className="block space-y-1">
                        <span className="text-[10px] text-[#8c98ad]">Position PnL (%)</span>
                        <input
                          type="number"
                          step="0.1"
                          value={cardPnlPct}
                          onChange={(e) => setCardPnlPct(e.target.value)}
                          className="w-full rounded border border-[#2b374d] bg-[#0b0f16] px-2.5 py-1.5 text-xs text-[#f4f5f7] tabular-nums focus:border-[#f97316] focus:outline-none"
                        />
                      </label>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block space-y-1">
                          <span className="text-[10px] text-[#8c98ad]">Slippage BPS</span>
                          <input
                            type="number"
                            value={cardBps}
                            onChange={(e) => setCardBps(e.target.value)}
                            className="w-full rounded border border-[#2b374d] bg-[#0b0f16] px-2.5 py-1.5 text-xs text-[#f4f5f7] tabular-nums focus:border-[#f97316] focus:outline-none"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[10px] text-[#8c98ad]">Grade (A-D)</span>
                          <input
                            type="text"
                            maxLength={1}
                            value={cardGrade}
                            onChange={(e) => setCardGrade(e.target.value.toUpperCase())}
                            className="w-full rounded border border-[#2b374d] bg-[#0b0f16] px-2.5 py-1.5 text-xs text-[#f4f5f7] focus:border-[#f97316] focus:outline-none"
                          />
                        </label>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={
                          cardMode === "pnl"
                            ? `/api/card?mode=pnl&symbol=${encodeURIComponent(
                                gateResult?.symbol || "SOL"
                              )}&pnlPct=${encodeURIComponent(
                                cardPnlPct
                              )}&sizeUsd=${encodeURIComponent(sizeInput || "100")}`
                            : `/api/card?mode=grade&symbol=${encodeURIComponent(
                                gateResult?.symbol || "SOL"
                              )}&bps=${encodeURIComponent(cardBps)}&grade=${encodeURIComponent(
                                cardGrade
                              )}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded border border-[#f97316] bg-[#f97316] px-3 py-1.5 text-[11px] font-bold text-[#06080c]"
                      >
                        <DownloadIcon className="h-3.5 w-3.5" />
                        <span>Open SVG Card</span>
                      </a>
                      <button
                        type="button"
                        onClick={async () => {
                          const rel =
                            cardMode === "pnl"
                              ? `/api/card?mode=pnl&symbol=${encodeURIComponent(
                                  gateResult?.symbol || "SOL"
                                )}&pnlPct=${encodeURIComponent(
                                  cardPnlPct
                                )}&sizeUsd=${encodeURIComponent(sizeInput || "100")}`
                              : `/api/card?mode=grade&symbol=${encodeURIComponent(
                                  gateResult?.symbol || "SOL"
                                )}&bps=${encodeURIComponent(cardBps)}&grade=${encodeURIComponent(
                                  cardGrade
                                )}`;
                          try {
                            await navigator.clipboard.writeText(window.location.origin + rel);
                            setCopiedCardUrl(true);
                            setTimeout(() => setCopiedCardUrl(false), 1400);
                          } catch {}
                        }}
                        className="inline-flex items-center gap-1.5 rounded border border-[#2b374d] bg-[#0b0f16] px-3 py-1.5 text-[11px] text-[#f4f5f7] hover:border-[#f97316]"
                      >
                        <CopyIcon className="h-3.5 w-3.5" />
                        <span>{copiedCardUrl ? "Copied URL" : "Copy Share URL"}</span>
                      </button>
                      <a
                        href={orbTokenUrl(tokenInput.trim())}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded border border-[#2b374d] bg-[#0b0f16] px-3 py-1.5 text-[11px] text-[#93c5fd] hover:border-[#0052FF]"
                      >
                        <span>Orb Token</span>
                        <ExternalLinkIcon className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "fills" && (
                recentFills.length === 0 ? (
                  <div className="flex flex-col sm:flex-row items-center gap-4 rounded-lg border border-[#1d2636] bg-[#0b0f16]/80 p-3.5 text-center sm:text-left">
                    <Premium3DStage
                      src="/illustrations/autopsy-card-3d.webp"
                      alt="Obsidian glass 1-second execution grade card"
                      badge="GRADE"
                      accent="orange"
                      compact
                      className="w-full max-w-[200px] shrink-0"
                    />
                    <div className="space-y-1 text-[#8c98ad]">
                      <div className="font-bold text-[#f4f5f7]">
                        No graded fills persisted yet.
                      </div>
                      <p className="text-[11px] leading-relaxed">
                        Grade any swap signature from Pool Tape or the Audit 1s Fill Grader to record slippage in bps and earn an A to D score card.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {recentFills.slice(0, 8).map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between gap-2 rounded border border-[#1d2636] bg-[#0b0f16] px-3 py-2 hover:border-[#f97316]"
                      >
                        <Link
                          href={`/audit?tab=fill&pool=${encodeURIComponent(f.pool)}&sig=${encodeURIComponent(
                            f.sig
                          )}`}
                          className="min-w-0 flex-1"
                        >
                          <div className="font-bold text-[#f4f5f7]">
                            {f.symbol || "POOL"} ({f.kind || "swap"})
                          </div>
                          <div className="truncate text-[11px] text-[#8c98ad]">
                            {shortAddress(f.sig, 6, 5)}, {formatFillBps(f.bps)}
                          </div>
                        </Link>
                        <div className="flex shrink-0 items-center gap-2">
                          <a
                            href={orbTxUrl(f.sig)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] text-[#93c5fd] hover:underline"
                          >
                            Orb Tx
                          </a>
                          <span className="rounded border border-[#f97316]/60 bg-[#f97316]/15 px-2 py-0.5 text-sm font-bold text-[#fb923c]">
                            {f.grade || "--"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* RIGHT ORDER TICKET & EXECUTION CONTROLS */}
        <aside
          className={`bg-[#0b0f16] p-3.5 sm:p-5 lg:col-span-4 space-y-3.5 ${
            mobilePane === "trade" ? "block" : "hidden lg:block"
          }`}
        >
          {/* Buy / Sell Direction Switch + Market / Limit Mode */}
          <div className="grid grid-cols-2 gap-2 font-mono text-xs">
            <div className="grid grid-cols-2 gap-1 rounded-md border border-[#1d2636] bg-[#06080c] p-1">
              {(["buy", "sell"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSide(s);
                    setQuoteData(null);
                    setQuoteError(null);
                    setExecError(null);
                  }}
                  className={`rounded py-1.5 font-bold uppercase transition-all ${
                    side === s
                      ? s === "buy"
                        ? "corvo-btn-buy text-[#06080c]"
                        : "corvo-btn-sell text-[#f4f5f7]"
                      : "text-[#a1adbf] hover:text-[#f4f5f7]"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-md border border-[#1d2636] bg-[#06080c] p-1">
              {(["market", "limit"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setOrderType(t);
                    setQuoteData(null);
                  }}
                  className={`rounded py-1.5 font-bold uppercase transition-colors ${
                    orderType === t
                      ? "bg-[#f97316] text-[#06080c]"
                      : "text-[#a1adbf] hover:text-[#f4f5f7]"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={fetchLiveQuote} className="space-y-3 font-mono text-xs">
            {/* Order Size USD (Buy) OR Token Quantity (Sell) + Balance Readout */}
            {side === "buy" ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-[#8c98ad] tabular-nums">
                  <label htmlFor="size-usd-input">Buy Size (USD)</label>
                  <span>
                    {walletAddress
                      ? `Bal ${portfolioNativeSol.toFixed(3)} SOL, `
                      : ""}
                    Cap ${effectivePerTradeCap}
                  </span>
                </div>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-2 text-[#8c98ad]">$</span>
                  <input
                    id="size-usd-input"
                    type="number"
                    min="0.5"
                    step="any"
                    max="100000"
                    value={sizeInput}
                    onChange={(e) => setSizeInput(e.target.value)}
                    className="w-full rounded border border-[#2b374d] bg-[#06080c] py-1.5 pl-7 pr-3 text-sm font-bold text-[#f4f5f7] tabular-nums focus:border-[#f97316] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {QUICK_SIZES.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSizeInput(String(preset))}
                      className={`rounded border py-1 text-[11px] font-semibold tabular-nums transition-colors ${
                        Number(sizeInput) === preset
                          ? "border-[#f97316] bg-[#f97316]/15 text-[#fb923c]"
                          : "border-[#1d2636] bg-[#06080c] text-[#a1adbf] hover:border-[#2b374d]"
                      }`}
                    >
                      ${preset}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-[#8c98ad] tabular-nums">
                  <label htmlFor="sell-qty-input">
                    Sell Qty ({gateResult?.symbol || "TOKEN"})
                  </label>
                  <span>
                    Bal{" "}
                    {selectedTokenHolding
                      ? selectedTokenHolding.balance.toLocaleString("en-US", {
                          maximumFractionDigits: 4,
                        })
                      : "0"}
                    {sizeUsdNumeric > 0 ? ` (~$${sizeUsdNumeric.toFixed(2)})` : ""}
                  </span>
                </div>
                <input
                  id="sell-qty-input"
                  type="number"
                  step="any"
                  min="0"
                  value={sellQtyInput}
                  onChange={(e) => setSellQtyInput(e.target.value)}
                  placeholder={`Enter ${gateResult?.symbol || "token"} amount...`}
                  className="w-full rounded border border-[#2b374d] bg-[#06080c] px-3 py-1.5 text-sm font-bold text-[#f4f5f7] tabular-nums focus:border-[#ef4444] focus:outline-none"
                />
                <div className="grid grid-cols-4 gap-1">
                  {[25, 50, 75, 100].map((pct) => {
                    const held = selectedTokenHolding?.balance ?? 0;
                    const disabled = held <= 0;
                    return (
                      <button
                        key={pct}
                        type="button"
                        disabled={disabled}
                        onClick={() =>
                          setSellQtyInput(
                            pct === 100 ? String(held) : (held * (pct / 100)).toPrecision(6)
                          )
                        }
                        className="rounded border border-[#1d2636] bg-[#06080c] py-1 text-[11px] font-semibold tabular-nums text-[#a1adbf] hover:border-[#ef4444] hover:text-[#f4f5f7] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {pct}%
                      </button>
                    );
                  })}
                </div>
                {!gateResult?.pass && (
                  <p className="text-[10px] text-[#86efac]">
                    Sell exits stay unlocked even when Buy Gate blocks entries.
                  </p>
                )}
              </div>
            )}

            {twoPctDepthUsd > 0 && (
              <div className="space-y-1 pt-0.5">
                <div className="flex justify-between text-[10px] text-[#8c98ad] tabular-nums">
                  <span>Pool 2% Depth Usage</span>
                  <span>
                    ${sizeUsdNumeric.toFixed(0)} / {formatCompactUsd(twoPctDepthUsd)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1d2636]">
                  <div
                    className={`h-full transition-all ${
                      depthUsagePct > 90 ? "bg-[#ef4444]" : "bg-[#22c55e]"
                    }`}
                    style={{ width: `${depthUsagePct}%` }}
                  />
                </div>
              </div>
            )}

            {/* Limit Price Controls */}
            {orderType === "limit" && (
              <div className="space-y-1.5 rounded border border-[#0052FF]/40 bg-[#06080c] p-2.5">
                <div className="flex items-center justify-between text-[11px] text-[#93c5fd]">
                  <label htmlFor="limit-usd-input">Target Limit Price (USD)</label>
                  <span className="tabular-nums">
                    Spot {formatPriceUsd(gateResult?.priceUsd ?? null)}
                  </span>
                </div>
                <input
                  id="limit-usd-input"
                  type="number"
                  step="any"
                  min="0"
                  value={limitPriceInput}
                  onChange={(e) => setLimitPriceInput(e.target.value)}
                  placeholder="Enter target USD price..."
                  className="w-full rounded border border-[#2b374d] bg-[#0b0f16] px-2.5 py-1.5 text-xs text-[#f4f5f7] tabular-nums focus:border-[#0052FF] focus:outline-none"
                />
                {gateResult?.priceUsd && gateResult.priceUsd > 0 && (
                  <div className="grid grid-cols-4 gap-1">
                    {[
                      { label: "Spot", mult: 1 },
                      { label: "-1%", mult: 0.99 },
                      { label: "-3%", mult: 0.97 },
                      { label: "-5%", mult: 0.95 },
                    ].map((d) => (
                      <button
                        key={d.label}
                        type="button"
                        onClick={() =>
                          setLimitPriceInput((gateResult.priceUsd! * d.mult).toPrecision(5))
                        }
                        className="rounded border border-[#1d2636] bg-[#0b0f16] py-1 text-[10px] text-[#a1adbf] hover:border-[#0052FF] hover:text-[#f4f5f7]"
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Live Route Preview right above Primary Action */}
            {quoteError && (
              <div className="rounded border border-[#ef4444]/40 bg-[#ef4444]/10 p-2.5 text-xs text-[#fca5a5]">
                {quoteError}
              </div>
            )}

            {quoteData && (
              <div className="space-y-1.5 rounded-md border border-[#1d2636] bg-[#06080c] p-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-[#f4f5f7]">
                    Route Quotes ({quoteData.side === "sell"
                      ? `${quoteData.qtyUi} ${gateResult?.symbol || "TOK"}`
                      : quoteData.contraAsset === "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
                      ? `${quoteData.qtyUi} USDC`
                      : `${quoteData.solIn} SOL`})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="submit"
                      disabled={quoteLoading || !canExecuteCurrentSide}
                      className="rounded border border-[#2b374d] bg-[#0b0f16] px-1.5 py-0.5 text-[10px] text-[#a1adbf] hover:border-[#f97316] hover:text-[#f4f5f7] disabled:opacity-40"
                    >
                      {quoteLoading ? "Sync..." : "Refresh"}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {(quoteData.rankedRoutes ?? []).map((route, rIdx) => {
                    const activeChoice = (selectedVenue || quoteData.venue) === route.venue;
                    const receiveSymbol =
                      quoteData.side === "sell"
                        ? quoteData.contraAsset === "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
                          ? "USDC"
                          : "SOL"
                        : gateResult?.symbol || "";
                    return (
                      <motion.div
                        key={route.venue}
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.16, delay: rIdx * 0.04 }}
                        onClick={() => {
                          if (route.available) setSelectedVenue(route.venue);
                        }}
                        className={`rounded border p-2 transition-colors ${
                          !route.available
                            ? "border-[#1d2636]/80 bg-[#0b0f16]/60 opacity-75"
                            : activeChoice
                            ? "cursor-pointer border-[#f97316]/75 bg-[#0b0f16]"
                            : "cursor-pointer border-[#1d2636] bg-[#0b0f16] hover:border-[#2b374d]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`font-bold truncate ${
                                route.isBest && route.available
                                  ? "text-[#22c55e]"
                                  : route.available
                                  ? "text-[#f4f5f7]"
                                  : "text-[#8c98ad]"
                              }`}
                            >
                              {route.label}
                            </span>
                            {route.isBest && route.available ? (
                              <span className="shrink-0 rounded border border-[#22c55e]/50 bg-[#22c55e]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#86efac]">
                                BEST
                              </span>
                            ) : (
                              <span className="shrink-0 rounded border border-[#1d2636] bg-[#06080c] px-1.5 py-0.5 text-[10px] text-[#8c98ad]">
                                #{rIdx + 1}
                              </span>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            {route.available ? (
                              <span className="font-bold text-[#22c55e]">
                                {route.outUi || "--"} {receiveSymbol}
                              </span>
                            ) : (
                              <span className="text-[10px] text-[#f59e0b]">Unavailable</span>
                            )}
                          </div>
                        </div>

                        {route.available ? (
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#8c98ad]">
                            <span className="truncate max-w-[185px] text-[#93c5fd]">
                              {route.routeLabel || route.venue}
                              {route.unitsConsumed ? ` (${route.unitsConsumed} CU)` : ""}
                            </span>
                            <span>
                              Fee{" "}
                              {route.estimatedFeeUsd != null
                                ? `$${route.estimatedFeeUsd.toFixed(3)}`
                                : `${route.feeBps} bps`}
                              , Impact{" "}
                              {route.impactPct != null ? `${route.impactPct.toFixed(3)}%` : "--"}
                            </span>
                          </div>
                        ) : (
                          <div className="mt-1 truncate text-[10px] text-[#8c98ad]">
                            {route.error || "Configure API key or switch order type."}
                          </div>
                        )}

                        {route.simWarning && (
                          <div className="mt-1 rounded border border-[#f59e0b]/40 bg-[#f59e0b]/10 px-2 py-0.5 text-[10px] text-[#fcd34d]">
                            {route.simWarning}
                          </div>
                        )}
                        {route.needsSetup && route.available && (
                          <div className="mt-1 text-[10px] text-[#8c98ad]">
                            1st-time SPL Approve setup tx required.
                          </div>
                        )}
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* PRIMARY EXECUTION BUTTON IMMEDIATELY ACCESSIBLE */}
            {!canExecuteCurrentSide ? (
              <button
                type="button"
                disabled
                className="w-full min-h-[44px] rounded-md border border-[#ef4444]/50 bg-[#ef4444]/15 px-4 py-2.5 text-xs font-bold text-[#fca5a5] cursor-not-allowed"
              >
                {gateLoading
                  ? "Evaluating CoinGecko Gate..."
                  : side === "buy"
                  ? `Buy Blocked by Gate${gateResult?.failed?.[0] ? ` (${gateResult.failed[0].replace(/_/g, " ")})` : ""}`
                  : "Sell Blocked"}
              </button>
            ) : !paperMode && (!walletAddress || walletKind === "telegram") ? (
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className={`w-full min-h-[44px] rounded-md border px-4 py-2.5 text-xs font-bold hover:brightness-110 ${
                  side === "sell"
                    ? "corvo-btn-sell border-[#ef4444] text-[#f4f5f7]"
                    : "corvo-btn-buy border-[#22c55e] text-[#06080c]"
                }`}
              >
                {walletKind === "telegram"
                  ? `Connect Browser Wallet to ${side === "buy" ? "Buy" : "Sell"}`
                  : `Connect Wallet & ${side === "buy" ? "Buy" : "Sell"} ${gateResult?.symbol || ""}`}
              </button>
            ) : !quoteData ? (
              <button
                type="submit"
                disabled={quoteLoading || !canExecuteCurrentSide}
                className="w-full min-h-[44px] rounded-md border border-[#f97316] bg-[#f97316] px-4 py-2.5 text-xs font-bold text-[#06080c] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {quoteLoading
                  ? "Quoting Best Solana Route..."
                  : canExecuteCurrentSide
                  ? `Quote ${side.toUpperCase()} (${orderType.toUpperCase()})`
                  : "Buy Blocked by Gate"}
              </button>
            ) : (
              <button
                type="button"
                onClick={executeTrade}
                disabled={execLoading || !canExecuteCurrentSide}
                className={`w-full min-h-[44px] rounded-md border px-4 py-2.5 text-xs font-bold hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 ${
                  side === "sell" && !paperMode
                    ? "corvo-btn-sell border-[#ef4444] text-[#f4f5f7]"
                    : "corvo-btn-buy border-[#22c55e] text-[#06080c]"
                }`}
              >
                {execLoading
                  ? "Waiting for Wallet Signature..."
                  : paperMode
                  ? `Record Demo ${side.toUpperCase()} Order`
                  : (selectedVenue || quoteData.venue) === "definitive-flash"
                  ? `Sign & ${side === "buy" ? "Buy" : "Sell"} ${gateResult?.symbol || ""} via Flash`
                  : `Sign & ${side === "buy" ? "Buy" : "Sell"} ${gateResult?.symbol || ""} Now`}
              </button>
            )}

            {execError && (
              <div className="rounded border border-[#ef4444]/40 bg-[#ef4444]/10 p-2.5 text-[11px] text-[#fca5a5]">
                {execError}
              </div>
            )}
            {execMessage && (
              <div className="rounded border border-[#22c55e]/50 bg-[#22c55e]/10 p-2.5 text-[11px] text-[#86efac]">
                {execMessage}
              </div>
            )}

            {/* Compact Wallet Trigger */}
            <div
              id="wallet-dock"
              className="space-y-1.5 rounded-md border border-[#1d2636] bg-[#06080c] p-2.5 font-mono text-xs"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[#f4f5f7]">Signer</span>
                {walletAddress ? (
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[#86efac]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
                      <span>{shortAddress(walletAddress, 4, 4)}</span>
                      <span className="font-normal text-[#8c98ad]">
                        ({tgIdentity || walletKind})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setWalletSwitchMode(false);
                        setWalletModalOpen(true);
                      }}
                      className="rounded border border-[#2b374d] bg-[#0b0f16] px-2 py-0.5 text-[10px] font-bold text-[#f4f5f7] hover:border-[#f97316]"
                    >
                      Account
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setWalletModalOpen(true)}
                    className="rounded border border-[#f97316] bg-[#f97316]/15 px-2.5 py-1 text-[11px] font-bold text-[#fb923c] transition-colors hover:bg-[#f97316] hover:text-[#06080c]"
                  >
                    Connect Wallet
                  </button>
                )}
              </div>
              {walletStatus && !walletModalOpen && (
                <p className="text-[11px] text-[#a1adbf]">{walletStatus}</p>
              )}
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded border border-[#1d2636] bg-[#06080c] px-3 py-2 text-[11px] text-[#a1adbf]">
              <span>Demo Paper Mode (0 mainnet spend)</span>
              <input
                type="checkbox"
                checked={paperMode}
                onChange={(e) => setPaperMode(e.target.checked)}
                className="h-4 w-4 accent-[#f97316]"
              />
            </label>

            {/* Risk Caps, Slippage & Target Mint */}
            <div className="space-y-2 rounded border border-[#1d2636] bg-[#06080c] p-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#8c98ad]">Slippage Tolerance</span>
                <span className="font-bold text-[#f4f5f7] tabular-nums">
                  {(effectiveSlippageBps / 100).toFixed(2)}% ({effectiveSlippageBps} bps)
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {SLIPPAGE_PRESETS.map((bps) => (
                  <button
                    key={bps}
                    type="button"
                    disabled={bps > safety.maxSlippageBps}
                    onClick={() => setUserSlippageBps(String(bps))}
                    className={`min-h-[28px] rounded border py-1 text-[10px] font-semibold tabular-nums ${
                      Number(userSlippageBps) === bps
                        ? "border-[#f97316] bg-[#f97316]/15 text-[#fb923c]"
                        : "border-[#1d2636] bg-[#0b0f16] text-[#a1adbf] hover:border-[#2b374d]"
                    }`}
                  >
                    {bps} bps
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="block space-y-1">
                  <span className="text-[10px] text-[#8c98ad]">Per-Trade Max (USD)</span>
                  <input
                    type="number"
                    min="1"
                    max={safety.maxTradeUsd}
                    value={userMaxTradeUsd}
                    onChange={(e) => setUserMaxTradeUsd(e.target.value)}
                    className="w-full rounded border border-[#1d2636] bg-[#0b0f16] px-2 py-1 text-xs text-[#f4f5f7] tabular-nums focus:border-[#f97316] focus:outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[10px] text-[#8c98ad]">
                    Daily Max (${dailySpentUsd.toFixed(0)} used)
                  </span>
                  <input
                    type="number"
                    min="1"
                    max={safety.dailyCapUsd}
                    value={userDailyCapUsd}
                    onChange={(e) => setUserDailyCapUsd(e.target.value)}
                    className="w-full rounded border border-[#1d2636] bg-[#0b0f16] px-2 py-1 text-xs text-[#f4f5f7] tabular-nums focus:border-[#f97316] focus:outline-none"
                  />
                </label>
              </div>
              <div className="space-y-1 pt-1">
                <div className="flex items-center justify-between text-[10px] text-[#8c98ad]">
                  <label htmlFor="mint-input">Target Solana Mint</label>
                  <div className="flex items-center gap-2">
                    <a
                      href={orbTokenUrl(tokenInput.trim())}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[28px] items-center px-1 text-[#93c5fd] hover:underline"
                    >
                      Orb Token
                    </a>
                    <button
                      type="button"
                      onClick={() => runGate(tokenInput, sizeUsdNumeric || 100)}
                      disabled={gateLoading}
                      className="inline-flex min-h-[28px] items-center px-1 text-[#f97316] hover:underline"
                    >
                      {gateLoading ? "Checking..." : "Re-Check Gate"}
                    </button>
                  </div>
                </div>
                <input
                  id="mint-input"
                  type="text"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste Solana token mint..."
                  className="w-full rounded border border-[#1d2636] bg-[#0b0f16] px-2.5 py-1 text-[11px] text-[#f4f5f7] placeholder:text-[#7c899e] focus:border-[#f97316] focus:outline-none"
                />
              </div>
            </div>
          </form>

          <SourceRequestBadge
            endpoint="/api/pool/chart, /api/gate, /api/flash/quote"
            label="Live CoinGecko OHLCV and Definitive Flash"
          />
        </aside>
      </div>

      {/* STICKY ANIMATED GLOW MOBILE BUY / SELL EXECUTION DOCK (< lg), shown only on Chart & Gate so Trade Ticket and Ledger tables are unobstructed */}
      {mobilePane === "chart" && (
        <div className="lg:hidden fixed inset-x-0 bottom-[53px] z-40 border-t border-[#2b374d] bg-[#06080c]/95 px-3 py-2 backdrop-blur-md shadow-[0_-10px_28px_rgba(0,0,0,0.78)]">
        <div className="mx-auto grid max-w-lg grid-cols-2 gap-2.5 font-mono text-xs">
          <button
            type="button"
            disabled={(execLoading && side === "buy") || Boolean(gateResult && !gateResult.pass)}
            onClick={() => {
              setSide("buy");
              setQuoteData(null);
              setQuoteError(null);
              setExecError(null);
              setMobilePane("trade");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className={`flex min-h-[44px] items-center justify-between rounded-md border px-3 py-2 font-bold ${
              gateResult && !gateResult.pass
                ? "border-[#ef4444]/50 bg-[#ef4444]/15 text-[#fca5a5] cursor-not-allowed"
                : "corvo-btn-buy border-[#22c55e] text-[#06080c]"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${gateResult && !gateResult.pass ? "bg-[#ef4444]" : "bg-[#06080c] animate-pulse"}`} />
              <span className="uppercase tracking-wide">{gateResult && !gateResult.pass ? "Locked" : "Buy"}</span>
            </span>
            <span className="rounded bg-[#06080c]/20 px-1.5 py-0.5 text-[10px] font-bold tabular-nums">
              {gateResult && !gateResult.pass ? "Gate" : `$${sizeInput || "100"}`}
            </span>
          </button>

          <button
            type="button"
            disabled={execLoading && side === "sell"}
            onClick={() => {
              setSide("sell");
              setQuoteData(null);
              setQuoteError(null);
              setExecError(null);
              setMobilePane("trade");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="corvo-btn-sell flex min-h-[44px] items-center justify-between rounded-md border border-[#ef4444] px-3 py-2 font-bold text-[#f4f5f7]"
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#f4f5f7] animate-pulse" />
              <span className="uppercase tracking-wide">Sell</span>
            </span>
            <span className="rounded bg-[#06080c]/30 px-1.5 py-0.5 text-[10px] font-bold tabular-nums">
              {selectedTokenHolding && selectedTokenHolding.balance > 0
                ? `${selectedTokenHolding.balance.toLocaleString("en-US", { maximumFractionDigits: 1 })}`
                : "Exit"}
            </span>
          </button>
        </div>
      </div>
      )}

      {/* STYLED MOTION TRANSACTION RECEIPT MODAL */}
      <AnimatePresence>
      {txModal && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={txModal.title}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => setTxModal(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080c]/85 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.93, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={{ type: "spring", stiffness: 360, damping: 28, mass: 0.7 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md overflow-hidden rounded-xl border border-[#2b374d] bg-[#0b0f16] font-mono text-xs shadow-[0_28px_70px_-18px_rgba(0,0,0,0.9)]"
          >
            <div
              className={`h-1 w-full ${
                txModal.phase === "pending"
                  ? "bg-gradient-to-r from-[#f97316] via-[#0052FF] to-[#f97316] animate-pulse"
                  : txModal.phase === "error"
                  ? "bg-gradient-to-r from-[#ef4444] via-[#f97316] to-[#ef4444]"
                  : txModal.action.includes("SELL")
                  ? "bg-gradient-to-r from-[#ef4444] via-[#f97316] to-[#22c55e]"
                  : "bg-gradient-to-r from-[#22c55e] via-[#0052FF] to-[#f97316]"
              }`}
            />

            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border ${
                      txModal.phase === "pending"
                        ? "border-[#f97316]/50 bg-[#f97316]/10"
                        : txModal.phase === "error"
                        ? "border-[#ef4444]/60 bg-[#ef4444]/10"
                        : "border-[#22c55e]/60 bg-[#22c55e]/10"
                    }`}
                  >
                    {txModal.phase === "pending" ? (
                      <svg viewBox="0 0 36 36" className="h-7 w-7" aria-hidden="true">
                        <motion.circle
                          cx="18"
                          cy="18"
                          r="13"
                          fill="none"
                          stroke="#f97316"
                          strokeWidth="2.5"
                          strokeDasharray="28 14"
                          strokeLinecap="round"
                          animate={{ rotate: 360 }}
                          transition={{ duration: 1.4, repeat: Infinity, ease: "linear" }}
                          style={{ originX: "18px", originY: "18px" }}
                        />
                        <circle cx="18" cy="18" r="4.5" fill="#0052FF" />
                      </svg>
                    ) : txModal.phase === "error" ? (
                      <AlertTriangleIcon className="h-5 w-5 text-[#ef4444]" />
                    ) : (
                      <svg viewBox="0 0 28 28" className="h-6 w-6" aria-hidden="true">
                        <motion.path
                          d="M6.5 14.5L11.5 19.5L21.5 9.5"
                          fill="none"
                          stroke="#22c55e"
                          strokeWidth="2.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          initial={{ pathLength: 0 }}
                          animate={{ pathLength: 1 }}
                          transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                        />
                      </svg>
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          txModal.phase === "error"
                            ? "border-[#ef4444]/50 bg-[#ef4444]/15 text-[#fca5a5]"
                            : txModal.phase === "pending"
                            ? "border-[#f97316]/50 bg-[#f97316]/15 text-[#fb923c]"
                            : txModal.action.includes("SELL")
                            ? "border-[#f97316]/60 bg-[#f97316]/15 text-[#fb923c]"
                            : "border-[#22c55e]/50 bg-[#22c55e]/15 text-[#86efac]"
                        }`}
                      >
                        {txModal.action}
                      </span>
                      {txModal.venue && (
                        <span className="rounded border border-[#1d2636] bg-[#06080c] px-1.5 py-0.5 text-[10px] text-[#93c5fd]">
                          {txModal.venue}
                        </span>
                      )}
                    </div>
                    <h2 className="mt-1 truncate text-sm font-bold text-[#f4f5f7]">
                      {txModal.title}
                    </h2>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setTxModal(null)}
                  className="shrink-0 rounded border border-[#2b374d] bg-[#06080c] px-2.5 py-1 text-[11px] font-semibold text-[#a1adbf] hover:border-[#f97316] hover:text-[#f4f5f7]"
                >
                  Close
                </button>
              </div>

              <p className="text-[11px] leading-relaxed text-[#a1adbf]">
                {txModal.summary}
              </p>

              {(txModal.symbol || txModal.sizeLabel || txModal.outLabel) && (
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#1d2636] bg-[#06080c] p-3 text-[11px] tabular-nums">
                  {txModal.symbol && (
                    <div>
                      <div className="text-[10px] uppercase text-[#7c899e]">Token</div>
                      <div className="mt-0.5 font-bold text-[#f4f5f7]">{txModal.symbol}</div>
                    </div>
                  )}
                  {txModal.sizeLabel && (
                    <div>
                      <div className="text-[10px] uppercase text-[#7c899e]">Input Size</div>
                      <div className="mt-0.5 font-bold text-[#f97316]">{txModal.sizeLabel}</div>
                    </div>
                  )}
                  {txModal.outLabel && (
                    <div className="col-span-2 border-t border-[#1d2636] pt-2">
                      <div className="text-[10px] uppercase text-[#7c899e]">Quoted Receive</div>
                      <div className="mt-0.5 font-bold text-[#22c55e]">{txModal.outLabel}</div>
                    </div>
                  )}
                </div>
              )}

              {(txModal.txSignature || txModal.orderId) && (
                <div className="space-y-1.5 rounded-lg border border-[#1d2636] bg-[#06080c] p-3">
                  <div className="text-[10px] uppercase tracking-wider text-[#7c899e]">
                    {txModal.txSignature ? "Transaction Signature" : "Order Reference"}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-bold text-[#f4f5f7] tabular-nums">
                      {shortAddress((txModal.txSignature || txModal.orderId) as string, 10, 8)}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const val = txModal.txSignature || txModal.orderId;
                        if (!val) return;
                        try {
                          await navigator.clipboard.writeText(val);
                          setCopiedTxSig(true);
                          setTimeout(() => setCopiedTxSig(false), 1400);
                        } catch {}
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-[#2b374d] bg-[#0b0f16] px-2.5 py-1 text-[10px] font-semibold text-[#f4f5f7] hover:border-[#f97316]"
                    >
                      <CopyIcon className="h-3 w-3" />
                      <span>{copiedTxSig ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  {txModal.txSignature && (
                    <a
                      href={orbTxUrl(txModal.txSignature)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-[#0052FF]/60 bg-[#0052FF]/15 px-3 py-1.5 text-[11px] font-bold text-[#93c5fd] hover:bg-[#0052FF]/25"
                    >
                      <span>Orb Tx</span>
                      <ExternalLinkIcon className="h-3 w-3" />
                    </a>
                  )}
                  {txModal.txSignature && (
                    <Link
                      href={
                        txModal.poolAddress
                          ? `/audit?tab=fill&pool=${encodeURIComponent(txModal.poolAddress)}&sig=${encodeURIComponent(
                              txModal.txSignature
                            )}`
                          : `/audit?tab=fill&sig=${encodeURIComponent(txModal.txSignature)}`
                      }
                      onClick={() => setTxModal(null)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#f97316]/60 bg-[#f97316]/15 px-3 py-1.5 text-[11px] font-bold text-[#fb923c] hover:bg-[#f97316] hover:text-[#06080c]"
                    >
                      <span>Grade 1s Fill</span>
                    </Link>
                  )}
                  {txModal.tokenMint && (
                    <a
                      href={orbTokenUrl(txModal.tokenMint)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#2b374d] bg-[#06080c] px-2.5 py-1.5 text-[11px] text-[#a1adbf] hover:border-[#0052FF] hover:text-[#93c5fd]"
                    >
                      <span>Orb Token</span>
                      <ExternalLinkIcon className="h-3 w-3" />
                    </a>
                  )}
                </div>

                {txModal.phase !== "pending" && (
                  <button
                    type="button"
                    onClick={() => setTxModal(null)}
                    className={`min-h-[36px] rounded border px-4 py-1.5 text-[11px] font-bold ${
                      txModal.phase === "error"
                        ? "border-[#ef4444] bg-[#ef4444] text-[#f4f5f7]"
                        : "border-[#f97316] bg-[#f97316] text-[#06080c]"
                    } hover:opacity-90`}
                  >
                    {txModal.phase === "error" ? "Dismiss" : "Done"}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* NON-CUSTODIAL WALLET LOGIN / USER ACCOUNT MODAL POPUP */}
      <AnimatePresence>
      {walletModalOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={
            walletAddress && !walletSwitchMode
              ? "Connected Account & Wallet"
              : safety.tgAuthConfigured
                ? "Connect Solana Wallet or Telegram"
                : "Connect Solana Wallet"
          }
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => {
            setWalletSwitchMode(false);
            setWalletModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080c]/85 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[88vh] overflow-y-auto overflow-x-hidden rounded-xl border border-[#2b374d] bg-[#0b0f16] font-mono text-xs shadow-[0_28px_70px_-18px_rgba(0,0,0,0.9)]"
          >
            <div
              className={`h-1 w-full ${
                walletAddress && !walletSwitchMode
                  ? "bg-gradient-to-r from-[#22c55e] via-[#0052FF] to-[#f97316]"
                  : "bg-gradient-to-r from-[#f97316] via-[#0052FF] to-[#f97316]"
              }`}
            />

            <div className="p-4 sm:p-5">
              <AnimatePresence mode="wait">
                {walletAddress && !walletSwitchMode ? (
                  <motion.div
                    key="user-account-modal"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3 border-b border-[#1d2636] pb-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1.5 rounded border border-[#22c55e]/50 bg-[#22c55e]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#86efac]">
                            <span className="signal-dot h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
                            ACTIVE
                          </span>
                          <span className="rounded border border-[#1d2636] bg-[#06080c] px-1.5 py-0.5 text-[10px] uppercase text-[#93c5fd]">
                            {tgIdentity || walletKind}
                          </span>
                        </div>
                        <h2 className="mt-1.5 text-sm font-bold text-[#f4f5f7]">
                          User Wallet Account
                        </h2>
                        <p className="mt-0.5 text-[11px] text-[#8c98ad]">
                          {walletKind === "telegram"
                            ? "Telegram wallet active for Portfolio & Deposit. Connect a browser wallet to sign mainnet swaps."
                            : "Non-custodial Solana signer armed for swap, Flash limit, and revoke execution."}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setWalletSwitchMode(false);
                          setWalletModalOpen(false);
                        }}
                        className="shrink-0 rounded border border-[#2b374d] bg-[#06080c] px-2.5 py-1 text-[11px] font-semibold text-[#a1adbf] hover:border-[#f97316] hover:text-[#f4f5f7]"
                      >
                        Close
                      </button>
                    </div>

                    {/* Copyable Address Pill */}
                    <div className="space-y-1.5 rounded-lg border border-[#1d2636] bg-[#06080c] p-3">
                      <div className="text-[10px] uppercase tracking-wider text-[#7c899e]">
                        Connected Solana Address
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-bold text-[#f4f5f7] tabular-nums">
                          {shortAddress(walletAddress, 8, 8)}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(walletAddress);
                              setCopiedWalletAddr(true);
                              setTimeout(() => setCopiedWalletAddr(false), 1400);
                            } catch {}
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded border border-[#2b374d] bg-[#0b0f16] px-2.5 py-1 text-[10px] font-semibold text-[#f4f5f7] hover:border-[#f97316]"
                        >
                          <CopyIcon className="h-3 w-3" />
                          <span>{copiedWalletAddr ? "Copied" : "Copy"}</span>
                        </button>
                      </div>
                    </div>

                    {/* Account Metrics Strip */}
                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#1d2636] bg-[#06080c] p-3 text-[11px] tabular-nums">
                      <div>
                        <div className="text-[10px] uppercase text-[#7c899e]">Native SOL</div>
                        <div className="mt-0.5 font-bold text-[#f4f5f7]">
                          {portfolioNativeSol.toFixed(4)} SOL
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-[#7c899e]">Portfolio USD</div>
                        <div className="mt-0.5 font-bold text-[#22c55e]">
                          ${portfolioTotalUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                        </div>
                      </div>
                      <div className="border-t border-[#1d2636] pt-2">
                        <div className="text-[10px] uppercase text-[#7c899e]">Tracked Orders</div>
                        <div className="mt-0.5 font-bold text-[#f97316]">{visibleOrders.length}</div>
                      </div>
                      <div className="border-t border-[#1d2636] pt-2">
                        <div className="text-[10px] uppercase text-[#7c899e]">Open Approvals</div>
                        <div className="mt-0.5 font-bold text-[#93c5fd]">{delegations.length}</div>
                      </div>
                    </div>

                    {/* Quick Account Actions */}
                    <div className="grid grid-cols-3 gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("portfolio");
                          if (typeof window !== "undefined" && window.innerWidth < 1024) {
                            setMobilePane("ledger");
                          }
                          refreshPortfolio(walletAddress);
                          setWalletModalOpen(false);
                        }}
                        className="min-h-[36px] rounded border border-[#2b374d] bg-[#06080c] px-2 py-1.5 font-semibold text-[#f4f5f7] hover:border-[#f97316]"
                      >
                        Portfolio
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("deposit");
                          if (typeof window !== "undefined" && window.innerWidth < 1024) {
                            setMobilePane("ledger");
                          }
                          setWalletModalOpen(false);
                        }}
                        className="min-h-[36px] rounded border border-[#0052FF]/60 bg-[#0052FF]/15 px-2 py-1.5 font-semibold text-[#93c5fd] hover:bg-[#0052FF]/25"
                      >
                        Deposit QR
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("approvals");
                          if (typeof window !== "undefined" && window.innerWidth < 1024) {
                            setMobilePane("ledger");
                          }
                          refreshDelegations(walletAddress);
                          setWalletModalOpen(false);
                        }}
                        className="min-h-[36px] rounded border border-[#f97316]/60 bg-[#f97316]/15 px-2 py-1.5 font-semibold text-[#fb923c] hover:bg-[#f97316] hover:text-[#06080c]"
                      >
                        Approvals
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-[11px]">
                      <a
                        href={orbAddressUrl(walletAddress)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#93c5fd] hover:underline"
                      >
                        <span>Inspect Account on Orb</span>
                        <ExternalLinkIcon className="h-3 w-3" />
                      </a>
                      <Link
                        href={`/audit?tab=rank&wallet=${encodeURIComponent(walletAddress)}`}
                        onClick={() => setWalletModalOpen(false)}
                        className="text-[#fb923c] hover:underline"
                      >
                        Cohort Wallet Rank
                      </Link>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1d2636] pt-3">
                      <button
                        type="button"
                        onClick={() => setWalletSwitchMode(true)}
                        className="min-h-[36px] rounded border border-[#2b374d] bg-[#06080c] px-3 py-1.5 text-[11px] font-semibold text-[#f4f5f7] hover:border-[#f97316]"
                      >
                        Switch Signer
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            disconnectWallet();
                            setWalletSwitchMode(false);
                            setWalletModalOpen(false);
                          }}
                          className="min-h-[36px] rounded border border-[#ef4444]/60 bg-[#ef4444]/15 px-3 py-1.5 text-[11px] font-bold text-[#fca5a5] hover:bg-[#ef4444] hover:text-[#f4f5f7]"
                        >
                          Disconnect
                        </button>
                        <button
                          type="button"
                          onClick={() => setWalletModalOpen(false)}
                          className="min-h-[36px] rounded border border-[#f97316] bg-[#f97316] px-4 py-1.5 text-[11px] font-bold text-[#06080c] hover:opacity-90"
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key="wallet-login-modal"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3 border-b border-[#1d2636] pb-3">
                      <div>
                        <h2 className="text-sm font-bold text-[#f4f5f7]">
                          Connect Non-Custodial Signer
                        </h2>
                        <p className="mt-0.5 text-[11px] text-[#8c98ad]">
                          {safety.tgAuthConfigured
                            ? "Choose a Solana browser wallet or authenticate with Telegram."
                            : "Choose a Solana browser wallet."}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {walletAddress && (
                          <button
                            type="button"
                            onClick={() => setWalletSwitchMode(false)}
                            className="rounded border border-[#2b374d] bg-[#06080c] px-2.5 py-1 text-[11px] font-semibold text-[#93c5fd] hover:border-[#0052FF]"
                          >
                            Back
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setWalletSwitchMode(false);
                            setWalletModalOpen(false);
                          }}
                          className="rounded border border-[#2b374d] bg-[#06080c] px-2.5 py-1 text-[11px] font-semibold text-[#a1adbf] hover:border-[#f97316] hover:text-[#f4f5f7]"
                        >
                          Close
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {walletOptions.map((opt, idx) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => connectBrowserWallet(opt.id)}
                          className={`flex min-h-[42px] items-center justify-between gap-1.5 rounded border px-3 py-2 text-[11px] font-bold transition-colors ${
                            walletOptions.length % 2 === 1 && idx === walletOptions.length - 1
                              ? "col-span-2"
                              : ""
                          } ${
                            walletKind === opt.id
                              ? "border-[#f97316] bg-[#f97316] text-[#06080c]"
                              : "border-[#2b374d] bg-[#06080c] text-[#f4f5f7] hover:border-[#f97316]"
                          }`}
                        >
                          <span className="truncate">{opt.label}</span>
                          {opt.detected && walletKind !== opt.id ? (
                            <span
                              className="inline-flex items-center gap-1 rounded border border-[#22c55e]/40 bg-[#22c55e]/15 px-1.5 py-0.5 text-[10px] font-normal text-[#86efac]"
                              title="Detected in browser"
                            >
                              Ready
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>

                    {safety.tgAuthConfigured ? (
                    <div className="border-t border-[#1d2636] pt-3 space-y-2.5">
                      <button
                        type="button"
                        onClick={connectTelegramWallet}
                        className={`w-full min-h-[40px] rounded border px-3 py-2 text-xs font-bold transition-colors ${
                          walletKind === "telegram"
                            ? "border-[#0052FF] bg-[#0052FF] text-[#f4f5f7]"
                            : "border-[#0052FF]/60 bg-[#0052FF]/15 text-[#93c5fd] hover:bg-[#0052FF]/25"
                        }`}
                      >
                        Telegram Login
                      </button>

                      {tgLoginSession && (
                        <div className="space-y-2 rounded border border-[#0052FF]/60 bg-[#06080c] p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#93c5fd]">
                              Confirm in @{tgLoginSession.bot}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setTgLoginSession(null);
                                setWalletStatus("Cancelled Telegram web login.");
                              }}
                              className="text-[10px] text-[#fca5a5] hover:underline"
                            >
                              Cancel
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            <img
                              src={`/api/qr?text=${encodeURIComponent(tgLoginSession.url)}`}
                              alt="Scan to confirm Telegram login"
                              width={96}
                              height={96}
                              className="h-24 w-24 rounded border border-[#1d2636]"
                            />
                            <div className="min-w-0 flex-1 space-y-2">
                              <p className="text-[11px] text-[#a1adbf]">
                                Open Telegram, tap Start and Confirm. Waiting for confirmation...
                              </p>
                              <a
                                href={tgLoginSession.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-[#0052FF] bg-[#0052FF] px-3 py-1.5 text-[11px] font-bold text-[#f4f5f7] hover:opacity-90"
                              >
                                <span>Open Telegram</span>
                                <ExternalLinkIcon className="h-3 w-3" />
                              </a>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                    ) : null}

                      {(showMobileLinks || walletOptions.every((o) => !o.detected)) && (
                        <div className="space-y-2 rounded border border-[#1d2636] bg-[#06080c] p-2.5 text-[11px]">
                          <div className="text-[#a1adbf]">
                            On mobile or without a browser extension? Open inside a wallet browser:
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <a
                              href={buildMobileWalletDeepLinks(
                                typeof window !== "undefined" ? window.location.href : "https://corvoflash.xyz/trade"
                              ).phantomUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded border border-[#f97316]/60 bg-[#f97316]/15 px-2.5 py-1.5 font-bold text-[#fb923c] hover:bg-[#f97316] hover:text-[#06080c]"
                            >
                              <span>Phantom App</span>
                              <ExternalLinkIcon className="h-3 w-3" />
                            </a>
                            <a
                              href={buildMobileWalletDeepLinks(
                                typeof window !== "undefined" ? window.location.href : "https://corvoflash.xyz/trade"
                              ).solflareUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded border border-[#2b374d] bg-[#0b0f16] px-2.5 py-1.5 font-bold text-[#f4f5f7] hover:border-[#f97316]"
                            >
                              <span>Solflare App</span>
                              <ExternalLinkIcon className="h-3 w-3" />
                            </a>
                          </div>
                        </div>
                      )}

                      {walletStatus && (
                        <p className="text-[11px] text-[#a1adbf]">{walletStatus}</p>
                      )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
