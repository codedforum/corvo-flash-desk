"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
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
import { AttributionBanner, SourceRequestBadge } from "./source-badge";
import { DeskBrainPanel } from "./desk-brain-panel";
import { GateStatusIrisSvg, Premium3DStage } from "./visuals";
import { formatCompactUsd, formatDateTimeUtc, formatFillBps, formatPriceUsd, shortAddress } from "./format";
import { orbAddressUrl, orbTokenUrl } from "@/lib/orb";
import type {
  GateCandidateItem,
  GateEvaluationResult,
  GradeFillResponse,
  PoolTradeRow,
} from "@/lib/gate-service";

interface DecisionLogEntry {
  id: string;
  at: string;
  symbol: string;
  token: string;
  sizeUsd: number;
  verdictStatus: GateEvaluationResult["verdictStatus"];
  failed: string[];
  gapBps: number | null;
  type: "GATE_CHECK" | "PAPER_SIM";
}

function GradeCandleSvg({ gradeData }: { gradeData: GradeFillResponse }) {
  const candles = gradeData.candles ?? [];
  const refPrice = gradeData.graded?.reference ?? 0;
  const paidPrice = Number(
    gradeData.fill?.kind === "sell"
      ? gradeData.fill?.price_from_in_usd ?? gradeData.fill?.price_to_in_usd ?? 0
      : gradeData.fill?.price_to_in_usd ?? gradeData.fill?.price_from_in_usd ?? 0
  );

  if (candles.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-md border border-[#1d2636] bg-[#06080c] p-4 font-mono text-xs text-[#7c899e]">
        No candle series returned for this timestamp; grade computed from {gradeData.graded?.peerTrades ?? 0} same-second peer trade(s).
      </div>
    );
  }

  const width = 680;
  const height = 210;
  const padX = 20;
  const padY = 22;
  const allPrices = [
    ...candles.flatMap((c) => [c.high, c.low]),
    ...(refPrice > 0 ? [refPrice] : []),
    ...(paidPrice > 0 ? [paidPrice] : []),
  ];
  const maxP = Math.max(...allPrices, 1e-12);
  const minP = Math.min(...allPrices);
  const span = Math.max(maxP - minP, maxP * 0.02, 1e-12);
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const yFor = (p: number) => padY + (1 - (p - minP) / span) * innerH;
  const stepX = innerW / Math.max(1, candles.length);

  return (
    <div className="rounded-md border border-[#1d2636] bg-[#06080c] p-3">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-52 w-full"
        role="img"
        aria-label="1-second candle comparison against fill and peer reference price"
      >
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1={padX}
            y1={padY + f * innerH}
            x2={width - padX}
            y2={padY + f * innerH}
            stroke="#1d2636"
            strokeDasharray="3 3"
          />
        ))}

        {candles.map((c, idx) => {
          const cx = padX + idx * stepX + stepX / 2;
          const yHigh = yFor(c.high);
          const yLow = yFor(c.low);
          const yOpen = yFor(c.open);
          const yClose = yFor(c.close);
          const bodyTop = Math.min(yOpen, yClose);
          const bodyH = Math.max(3, Math.abs(yClose - yOpen));
          const isUp = c.close >= c.open;
          const bodyW = Math.min(22, Math.max(6, stepX * 0.48));

          return (
            <g key={c.timestamp}>
              {c.containsFill && (
                <rect
                  x={cx - stepX * 0.42}
                  y={padY - 6}
                  width={stepX * 0.84}
                  height={innerH + 12}
                  rx="4"
                  fill="#f97316"
                  fillOpacity="0.12"
                  stroke="#f97316"
                  strokeOpacity="0.45"
                  strokeDasharray="3 2"
                />
              )}
              <line
                x1={cx}
                y1={yHigh}
                x2={cx}
                y2={yLow}
                stroke={isUp ? "#22c55e" : "#ef4444"}
                strokeWidth="1.5"
              />
              <rect
                x={cx - bodyW / 2}
                y={bodyTop}
                width={bodyW}
                height={bodyH}
                rx="1.5"
                fill={isUp ? "#22c55e" : "#ef4444"}
              />
            </g>
          );
        })}

        {refPrice > 0 && (
          <g>
            <line
              x1={padX}
              y1={yFor(refPrice)}
              x2={width - padX}
              y2={yFor(refPrice)}
              stroke="#0052FF"
              strokeWidth="1.8"
              strokeDasharray="6 3"
            />
            <rect x={padX} y={Math.max(4, yFor(refPrice) - 18)} width="144" height="16" rx="3" fill="#0052FF" />
            <text
              x={padX + 6}
              y={Math.max(15, yFor(refPrice) - 7)}
              fill="#f4f5f7"
              fontFamily="ui-monospace, monospace"
              fontSize="9"
              fontWeight="700"
            >
              REF {formatPriceUsd(refPrice)}
            </text>
          </g>
        )}

        {paidPrice > 0 && (
          <g>
            <line
              x1={padX}
              y1={yFor(paidPrice)}
              x2={width - padX}
              y2={yFor(paidPrice)}
              stroke="#f97316"
              strokeWidth="1.8"
            />
            <rect
              x={width - padX - 148}
              y={Math.max(4, yFor(paidPrice) - 18)}
              width="148"
              height="16"
              rx="3"
              fill="#f97316"
            />
            <text
              x={width - padX - 142}
              y={Math.max(15, yFor(paidPrice) - 7)}
              fill="#06080c"
              fontFamily="ui-monospace, monospace"
              fontSize="9"
              fontWeight="700"
            >
              PAID {formatPriceUsd(paidPrice)}
            </text>
          </g>
        )}
      </svg>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#a1adbf]">
        <span>Resolution: {gradeData.candleResolution}</span>
        <span>Dashed frame = candle containing fill timestamp</span>
      </div>
    </div>
  );
}

export function GateView({
  initialCandidates,
  initialFetchedAt,
  initialToken = "",
  initialPool = "",
  initialSig = "",
}: {
  initialCandidates: GateCandidateItem[];
  initialFetchedAt: string;
  initialToken?: string;
  initialPool?: string;
  initialSig?: string;
}) {
  const defaultCand = initialCandidates[0];
  const [activeMode, setActiveMode] = useState<"gate" | "grade">(initialSig ? "grade" : "gate");

  const [tokenInput, setTokenInput] = useState(initialToken || defaultCand?.token || "");
  const [sizeInput, setSizeInput] = useState("500");
  const [gateLoading, setGateLoading] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);
  const [gateResult, setGateResult] = useState<GateEvaluationResult | null>(null);
  const [paperSimMessage, setPaperSimMessage] = useState<string | null>(null);
  const [decisionLog, setDecisionLog] = useState<DecisionLogEntry[]>([]);

  const [poolInput, setPoolInput] = useState(initialPool || defaultCand?.pool || "");
  const [sigInput, setSigInput] = useState(initialSig);
  const [paidInput, setPaidInput] = useState("");
  const [poolTrades, setPoolTrades] = useState<PoolTradeRow[]>([]);
  const [tradesLoading, setTradesLoading] = useState(false);
  const [gradeLoading, setGradeLoading] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [gradeResult, setGradeResult] = useState<GradeFillResponse | null>(null);
  const [copiedCard, setCopiedCard] = useState(false);
  const [demoPaperMode, setDemoPaperMode] = useState(false);
  const [recentFills, setRecentFills] = useState<
    Array<{
      id: string;
      pool: string;
      sig: string;
      symbol: string | null;
      grade: string | null;
      bps: number | null;
      gradedAt: string;
    }>
  >([]);

  async function runGateCheck(token: string, size: number, forceRefresh = false) {
    const clean = token.trim();
    if (!clean) {
      setGateError("Enter a Solana token mint address.");
      return;
    }
    setGateLoading(true);
    setGateError(null);
    setPaperSimMessage(null);
    try {
      const res = await fetch(
        `/api/gate?token=${encodeURIComponent(clean)}&size=${size}${forceRefresh ? "&refresh=true" : ""}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.issues?.[0]?.message || json?.error || `HTTP ${res.status}`);
      }
      const data = json as GateEvaluationResult;
      setGateResult(data);
      if (data.pool) {
        setPoolInput(data.pool);
      }
      setDecisionLog((prev) => [
        {
          id: `${Date.now()}-${clean.slice(0, 6)}`,
          at: new Date().toISOString(),
          symbol: data.symbol,
          token: data.token,
          sizeUsd: data.sizeUsd,
          verdictStatus: data.verdictStatus,
          failed: data.failed,
          gapBps: data.quoteCheck.gapBps,
          type: "GATE_CHECK",
        },
        ...prev.slice(0, 14),
      ]);
    } catch (err) {
      setGateError(err instanceof Error ? err.message : "Gate evaluation failed");
    } finally {
      setGateLoading(false);
    }
  }

  async function loadPoolTrades(poolAddr: string) {
    const clean = poolAddr.trim();
    if (!clean) return;
    setTradesLoading(true);
    setGradeError(null);
    try {
      const res = await fetch(`/api/gate/candidates?pool=${encodeURIComponent(clean)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || `HTTP ${res.status}`);
      setPoolTrades((json.trades ?? []) as PoolTradeRow[]);
    } catch (err) {
      setGradeError(err instanceof Error ? err.message : "Failed to load pool trades");
    } finally {
      setTradesLoading(false);
    }
  }

  async function runFillGrade(poolAddr: string, sig: string, paidOverride?: number) {
    const cleanPool = poolAddr.trim();
    const cleanSig = sig.trim();
    if (!cleanPool || !cleanSig) {
      setGradeError("Provide both a pool address and a transaction signature.");
      return;
    }
    setGradeLoading(true);
    setGradeError(null);
    try {
      const qs = new URLSearchParams({ pool: cleanPool, sig: cleanSig });
      if (paidOverride && paidOverride > 0) qs.set("paid", String(paidOverride));
      const res = await fetch(`/api/grade?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || json?.message || `HTTP ${res.status}`);
      }
      setGradeResult(json as GradeFillResponse);
      if (Array.isArray(json.recentFills)) {
        setRecentFills(json.recentFills);
      }
    } catch (err) {
      setGradeResult(null);
      setGradeError(err instanceof Error ? err.message : "Failed to grade fill");
    } finally {
      setGradeLoading(false);
    }
  }

  useEffect(() => {
    fetch("/api/fills?limit=12", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && Array.isArray(j.fills)) setRecentFills(j.fills);
      })
      .catch(() => {});
    if (initialToken) {
      runGateCheck(initialToken, 500);
    }
    if (initialPool && initialSig) {
      runFillGrade(initialPool, initialSig);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleGateSubmit(e: FormEvent) {
    e.preventDefault();
    runGateCheck(tokenInput, Number(sizeInput || 0));
  }

  function handlePaperSimulate() {
    if (!gateResult || !gateResult.pass) return;
    const adjustedSize =
      gateResult.verdictStatus === "SIZE_DOWN"
        ? Math.round(gateResult.sizeUsd * 0.5)
        : gateResult.sizeUsd;
    setPaperSimMessage(
      `Paper simulation cleared for ${gateResult.symbol} at $${adjustedSize.toLocaleString("en-US")} (no wallet popup, zero onchain spend).`
    );
    setDecisionLog((prev) => [
      {
        id: `${Date.now()}-sim`,
        at: new Date().toISOString(),
        symbol: gateResult.symbol,
        token: gateResult.token,
        sizeUsd: adjustedSize,
        verdictStatus: gateResult.verdictStatus,
        failed: gateResult.failed,
        gapBps: gateResult.quoteCheck.gapBps,
        type: "PAPER_SIM",
      },
      ...prev.slice(0, 14),
    ]);
  }

  const irisState = gateLoading
    ? "CHECKING"
    : gateResult
    ? gateResult.verdictStatus
    : "IDLE";

  const shareCardUrl =
    gradeResult?.graded?.ok && gradeResult.symbol
      ? `/api/card?symbol=${encodeURIComponent(gradeResult.symbol)}&bps=${encodeURIComponent(
          String(gradeResult.graded.bps ?? 0)
        )}&grade=${encodeURIComponent(gradeResult.graded.grade ?? "A")}&source=${encodeURIComponent(
          gradeResult.graded.source ?? "peer_trades_same_second"
        )}`
      : null;

  return (
    <div className="space-y-6">
      <AttributionBanner
        generated={gateResult?.fetchedAt || initialFetchedAt}
        subtitle="Pre-Trade Risk Gate and 1-Second Execution Fill Grader"
      />

      {/* Hero Header Stage with Higgsfield Vault Render */}
      <motion.section
        initial={{ opacity: 1, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="overflow-hidden rounded-lg border border-[#1d2636] bg-[#0b0f16]"
      >
        <div className="grid grid-cols-1 items-center gap-6 p-5 sm:p-6 lg:grid-cols-12">
          <div className="min-w-0 space-y-3 lg:col-span-8">
            <h1 className="text-2xl font-bold tracking-tight text-[#f4f5f7] sm:text-3xl">
              Pre-Trade Gate &amp; 1-Second Fill Grader
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-[#a1adbf] sm:text-sm">
              Gate is our rule. Fields are CoinGecko. A Solana buy remains locked until mint authority, freeze authority, concentration, developer share, pool age, liquidity, and depth checks pass.
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActiveMode("gate")}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-md border px-4 py-2 font-mono text-xs font-bold transition-colors ${
                  activeMode === "gate"
                    ? "border-[#f97316] bg-[#f97316] text-[#06080c]"
                    : "border-[#2b374d] bg-[#111824] text-[#a1adbf] hover:text-[#f4f5f7]"
                }`}
              >
                <ShieldLockIcon className="h-4 w-4" />
                <span>Pre-Trade Gate</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveMode("grade");
                  if (poolInput && poolTrades.length === 0) {
                    loadPoolTrades(poolInput);
                  }
                }}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-md border px-4 py-2 font-mono text-xs font-bold transition-colors ${
                  activeMode === "grade"
                    ? "border-[#0052FF] bg-[#0052FF] text-[#f4f5f7]"
                    : "border-[#2b374d] bg-[#111824] text-[#a1adbf] hover:text-[#f4f5f7]"
                }`}
              >
                <span>1s Fill Grader</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-center lg:col-span-4">
            <Premium3DStage
              src="/illustrations/gate-vault.webp"
              alt="Cryptographic vault lock iris"
              badge="7-RULE GATE"
              caption="Atomic Risk Iris"
              accent="blue"
              priority
              className="w-full max-w-[270px]"
            />
          </div>
        </div>
      </motion.section>

      <AnimatePresence mode="wait">
        {activeMode === "gate" ? (
          <motion.div
            key="gate-panel"
            initial={{ opacity: 1, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-5"
          >
            {/* Candidate Board Strip */}
            <section className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
                  Solana Pool Candidates (Click to Run Gate)
                </h2>
                <span className="font-mono text-[11px] text-[#7c899e]">
                  Source: /onchain/pools/megafilter + study cohort
                </span>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {initialCandidates.slice(0, 8).map((c) => {
                  const isCurrent = tokenInput.trim() === c.token;
                  return (
                    <button
                      key={c.token}
                      type="button"
                      onClick={() => {
                        setTokenInput(c.token);
                        setPoolInput(c.pool);
                        runGateCheck(c.token, Number(sizeInput || 500));
                      }}
                      className={`rounded-md border p-3 text-left font-mono text-xs transition-all hover:-translate-y-0.5 ${
                        isCurrent
                          ? "border-[#f97316] bg-[#111824]"
                          : "border-[#1d2636] bg-[#06080c] hover:border-[#2b374d]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#f4f5f7]">{c.symbol}</span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] ${
                            c.source === "megafilter"
                              ? "border-[#0052FF]/50 bg-[#0052FF]/15 text-[#93c5fd]"
                              : "border-[#1d2636] bg-[#0b0f16] text-[#a1adbf]"
                          }`}
                        >
                          {c.source}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-[11px] text-[#7c899e]">
                        {shortAddress(c.token, 6, 5)}
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-[#a1adbf] tabular-nums">
                        <span>
                          {c.liquidityUsd > 0
                            ? `LP ${formatCompactUsd(c.liquidityUsd)}`
                            : c.poolName}
                        </span>
                        {c.priceChange24hPct !== null && (
                          <span
                            className={
                              c.priceChange24hPct >= 0 ? "text-[#22c55e]" : "text-[#ef4444]"
                            }
                          >
                            {c.priceChange24hPct >= 0 ? "+" : ""}
                            {c.priceChange24hPct.toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Gate Input & Live Verdict */}
            <section className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-5 space-y-5">
              <form onSubmit={handleGateSubmit} className="flex flex-col gap-3 lg:flex-row">
                <div className="relative flex-1">
                  <SearchIcon className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#7c899e]" />
                  <input
                    type="text"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder="Solana token mint address..."
                    aria-label="Solana token mint address"
                    className="w-full min-h-[42px] rounded-md border border-[#2b374d] bg-[#06080c] py-2 pl-9 pr-3 font-mono text-xs text-[#f4f5f7] placeholder:text-[#7c899e] focus:border-[#f97316] focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="gate-size-usd" className="font-mono text-xs text-[#a1adbf]">
                    Order USD
                  </label>
                  <input
                    id="gate-size-usd"
                    type="number"
                    min={0}
                    max={10000000}
                    value={sizeInput}
                    onChange={(e) => setSizeInput(e.target.value)}
                    className="w-28 min-h-[42px] rounded-md border border-[#2b374d] bg-[#06080c] px-3 py-2 font-mono text-xs text-[#f4f5f7] tabular-nums focus:border-[#f97316] focus:outline-none"
                  />
                  {["100", "500", "2500"].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSizeInput(preset)}
                      className={`hidden sm:inline-flex min-h-[42px] items-center rounded border px-2.5 font-mono text-xs ${
                        sizeInput === preset
                          ? "border-[#f97316]/60 bg-[#f97316]/15 text-[#fb923c]"
                          : "border-[#1d2636] bg-[#06080c] text-[#7c899e] hover:text-[#f4f5f7]"
                      }`}
                    >
                      ${preset}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  disabled={gateLoading}
                  className="min-h-[42px] rounded-md border border-[#f97316] bg-[#f97316] px-5 py-2 font-mono text-xs font-bold text-[#06080c] transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {gateLoading ? "Checking CoinGecko..." : "Run Gate"}
                </button>
              </form>

              {gateError && (
                <div
                  role="alert"
                  className="rounded-md border border-[#ef4444]/50 bg-[#ef4444]/10 px-4 py-3 font-mono text-xs text-[#fca5a5]"
                >
                  {gateError}
                </div>
              )}

              {/* Verdict Panel */}
              <div
                className={`rounded-lg border p-5 transition-colors ${
                  !gateResult
                    ? "border-[#1d2636] bg-[#06080c]"
                    : gateResult.verdictStatus === "UNLOCKED"
                    ? "border-[#22c55e]/60 bg-[#22c55e]/5"
                    : gateResult.verdictStatus === "SIZE_DOWN"
                    ? "border-[#f59e0b]/60 bg-[#f59e0b]/5"
                    : "border-[#ef4444]/60 bg-[#ef4444]/5"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <GateStatusIrisSvg status={irisState} />
                    <div className="space-y-1">
                      <div className="font-mono text-[11px] uppercase tracking-wider text-[#a1adbf]">
                        {gateResult ? `${gateResult.symbol} (${gateResult.name})` : "Awaiting Token"}
                      </div>
                      <div className="text-xl font-bold tracking-tight text-[#f4f5f7] sm:text-2xl">
                        {!gateResult
                          ? "Select a candidate or paste a Solana mint"
                          : gateResult.verdictStatus === "UNLOCKED"
                          ? "BUY UNLOCKED"
                          : gateResult.verdictStatus === "SIZE_DOWN"
                          ? "BUY UNLOCKED (SIZE DOWN ADVISED)"
                          : "BUY LOCKED"}
                      </div>
                      <p className="font-mono text-xs text-[#a1adbf]">
                        {!gateResult
                          ? "All 7 CoinGecko token and pool rules are checked before any execution action unlocks."
                          : gateResult.pass
                          ? `All rules passed for $${gateResult.sizeUsd.toLocaleString("en-US")} order. Gate is our rule; fields are CoinGecko.`
                          : `Blocked on: ${gateResult.failed.join(", ")}. Gate is our rule; fields are CoinGecko.`}
                      </p>
                    </div>
                  </div>

                  {gateResult && (
                    <div className="flex flex-wrap items-center gap-2">
                      {gateResult.pass ? (
                        <Link
                          href={`/trade?token=${encodeURIComponent(gateResult.token)}&size=${encodeURIComponent(
                            gateResult.verdictStatus === "SIZE_DOWN"
                              ? Math.round(gateResult.sizeUsd * 0.5)
                              : gateResult.sizeUsd
                          )}`}
                          className="inline-flex min-h-[42px] items-center rounded-md border border-[#f97316] bg-[#f97316] px-4 py-2 font-mono text-xs font-bold text-[#06080c] transition-opacity hover:opacity-90"
                        >
                          {gateResult.verdictStatus === "SIZE_DOWN"
                            ? "Quote Size-Down Trade on Desk"
                            : "Quote & Sign on Trade Desk"}
                        </Link>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="min-h-[42px] cursor-not-allowed rounded-md border border-[#ef4444]/40 bg-[#111824] px-4 py-2 font-mono text-xs font-bold text-[#7c899e] opacity-60"
                        >
                          Sign Blocked by Gate
                        </button>
                      )}
                      {gateResult.pool && (
                        <button
                          type="button"
                          onClick={() => {
                            setPoolInput(gateResult.pool || "");
                            setActiveMode("grade");
                            if (gateResult.pool) loadPoolTrades(gateResult.pool);
                          }}
                          className="min-h-[42px] rounded-md border border-[#0052FF]/60 bg-[#0052FF]/15 px-3.5 py-2 font-mono text-xs font-semibold text-[#93c5fd] hover:bg-[#0052FF]/25"
                        >
                          Grade Pool Fills
                        </button>
                      )}
                      <a
                        href={orbTokenUrl(gateResult.token)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[42px] items-center gap-1 rounded-md border border-[#2b374d] bg-[#111824] px-3 py-2 font-mono text-xs font-semibold text-[#93c5fd] hover:border-[#0052FF]"
                      >
                        <span>Orb Token</span>
                        <ExternalLinkIcon className="h-3 w-3" />
                      </a>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#1d2636] bg-[#06080c] px-2.5 py-2 font-mono text-[11px] text-[#a1adbf]">
                        <input
                          type="checkbox"
                          checked={demoPaperMode}
                          onChange={(e) => setDemoPaperMode(e.target.checked)}
                          className="h-3.5 w-3.5 accent-[#f97316]"
                        />
                        <span>Demo Toggle</span>
                      </label>
                      {demoPaperMode && gateResult.pass && (
                        <button
                          type="button"
                          onClick={handlePaperSimulate}
                          className="min-h-[42px] rounded-md border border-[#22c55e] bg-[#22c55e]/20 px-3 py-2 font-mono text-xs font-bold text-[#86efac] hover:bg-[#22c55e]/30"
                        >
                          Run Paper Demo
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {paperSimMessage && (
                  <div className="mt-4 rounded-md border border-[#22c55e]/50 bg-[#06080c] px-3.5 py-2.5 font-mono text-xs text-[#86efac]">
                    {paperSimMessage}
                  </div>
                )}
              </div>

              {gateResult && (
                <div className="space-y-5">
                  {/* Metrics Strip */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 font-mono tabular-nums">
                    <div className="rounded-md border border-[#1d2636] bg-[#06080c] p-3.5">
                      <div className="text-[10px] uppercase text-[#7c899e]">CoinGecko Price</div>
                      <div className="mt-1 text-lg font-bold text-[#f4f5f7]">
                        {formatPriceUsd(gateResult.priceUsd)}
                      </div>
                      <div className="mt-1 text-[11px] text-[#7c899e]">
                        GT Score: {gateResult.gtScore !== null ? gateResult.gtScore.toFixed(1) : "--"}
                      </div>
                    </div>

                    <div className="rounded-md border border-[#1d2636] bg-[#06080c] p-3.5">
                      <div className="text-[10px] uppercase text-[#7c899e]">Pool Reserve</div>
                      <div className="mt-1 text-lg font-bold text-[#f97316]">
                        {formatCompactUsd(gateResult.poolLiquidity)}
                      </div>
                      <div className="mt-1 text-[11px] text-[#7c899e]">
                        {gateResult.poolCreatedAt
                          ? `Created ${formatDateTimeUtc(gateResult.poolCreatedAt)}`
                          : "Creation time unavailable"}
                      </div>
                    </div>

                    <div className="rounded-md border border-[#1d2636] bg-[#06080c] p-3.5">
                      <div className="text-[10px] uppercase text-[#7c899e]">
                        Top 10 Ex-Pool Share
                      </div>
                      <div className="mt-1 text-lg font-bold text-[#93c5fd]">
                        {gateResult.top10ExPoolPct !== null
                          ? `${gateResult.top10ExPoolPct.toFixed(1)}%`
                          : "--"}
                      </div>
                      <div className="mt-1 text-[11px] text-[#7c899e]">
                        Holders: {gateResult.holdersCount?.toLocaleString("en-US") ?? "--"}
                      </div>
                    </div>

                    <div className="rounded-md border border-[#1d2636] bg-[#06080c] p-3.5">
                      <div className="text-[10px] uppercase text-[#7c899e]">
                        Route Quote vs CoinGecko
                      </div>
                      <div
                        className={`mt-1 text-lg font-bold ${
                          !gateResult.quoteCheck.available
                            ? "text-[#a1adbf]"
                            : gateResult.quoteCheck.sizeDownRecommended
                            ? "text-[#f59e0b]"
                            : "text-[#22c55e]"
                        }`}
                      >
                        {gateResult.quoteCheck.gapBps !== null
                          ? `${gateResult.quoteCheck.gapBps >= 0 ? "+" : ""}${gateResult.quoteCheck.gapBps} bps`
                          : "N/A"}
                      </div>
                      <div className="mt-1 truncate text-[11px] text-[#7c899e]" title={gateResult.quoteCheck.note}>
                        {gateResult.quoteCheck.routeLabel || gateResult.quoteCheck.note}
                      </div>
                    </div>
                  </div>

                  {/* Rule Matrix + Top Holders Ex-Pool */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                    <div className="overflow-x-auto rounded-md border border-[#1d2636] bg-[#06080c] lg:col-span-7">
                      <table className="w-full text-left font-mono text-xs">
                        <thead className="border-b border-[#1d2636] text-[10px] uppercase text-[#7c899e]">
                          <tr>
                            <th className="px-3 py-2.5">Rule</th>
                            <th className="px-3 py-2.5">Status</th>
                            <th className="px-3 py-2.5">Value</th>
                            <th className="px-3 py-2.5">Limit</th>
                            <th className="px-3 py-2.5">Raw Field</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1d2636] tabular-nums">
                          {gateResult.checks.map((c) => (
                            <tr key={c.id} className="hover:bg-[#0b0f16]">
                              <td className="px-3 py-2.5 font-sans font-medium text-[#f4f5f7]">
                                {c.label}
                              </td>
                              <td className="px-3 py-2.5">
                                {c.pass ? (
                                  <span className="inline-flex items-center gap-1 rounded border border-[#22c55e]/50 bg-[#22c55e]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#86efac]">
                                    <CheckCircleIcon className="h-3 w-3" /> PASS
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded border border-[#ef4444]/60 bg-[#ef4444]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#fca5a5]">
                                    <AlertTriangleIcon className="h-3 w-3" /> FAIL
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-[#f4f5f7]">
                                {c.value !== null && c.value !== undefined ? String(c.value) : "--"}
                              </td>
                              <td className="px-3 py-2.5 text-[#7c899e]">
                                {c.limit !== null && c.limit !== undefined ? String(c.limit) : "--"}
                              </td>
                              <td className="px-3 py-2.5 text-[#7c899e]">
                                {String(c.raw ?? "--").slice(0, 24)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="rounded-md border border-[#1d2636] bg-[#06080c] p-4 lg:col-span-5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#93c5fd]">
                          Top Holders (AMM Pool Tagged)
                        </h3>
                        <div className="flex items-center gap-2.5">
                          <a
                            href={orbTokenUrl(gateResult.token)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-[#93c5fd] hover:underline"
                          >
                            <span>Orb Token</span>
                            <ExternalLinkIcon className="h-3 w-3" />
                          </a>
                          {gateResult.poolUrl && (
                            <a
                              href={gateResult.poolUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#93c5fd] hover:underline"
                            >
                              <span>GeckoTerminal</span>
                              <ExternalLinkIcon className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>

                      {gateResult.topHolders.length === 0 ? (
                        <p className="mt-4 font-mono text-xs text-[#7c899e]">
                          Top holder breakdown unavailable for this mint; rule check used token info distribution.
                        </p>
                      ) : (
                        <div className="mt-3 space-y-2 font-mono text-[11px] tabular-nums">
                          {gateResult.topHolders.slice(0, 8).map((h, i) => (
                            <div key={`${h.address}-${i}`} className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-[#a1adbf]">
                                  <a
                                    href={orbAddressUrl(h.address)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="hover:text-[#93c5fd] hover:underline"
                                  >
                                    {shortAddress(h.address, 5, 4)}
                                  </a>
                                  {h.isPool && (
                                    <span className="ml-1.5 rounded border border-[#0052FF]/50 bg-[#0052FF]/15 px-1 text-[10px] text-[#93c5fd]">
                                      POOL
                                    </span>
                                  )}
                                </span>
                                <span className="font-bold text-[#f4f5f7]">
                                  {h.percentage.toFixed(2)}%
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded bg-[#111824]">
                                <div
                                  style={{ width: `${Math.min(100, h.percentage)}%` }}
                                  className={`h-full ${h.isPool ? "bg-[#0052FF]" : "bg-[#f97316]"}`}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Source Calls */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {gateResult.sourceRequests.map((s) => (
                      <div
                        key={s.label}
                        className="rounded border border-[#1d2636] bg-[#06080c] px-3 py-2 font-mono text-[11px]"
                      >
                        <div className="flex items-center justify-between text-[#a1adbf]">
                          <span>{s.label}</span>
                          <span className="text-[#86efac]">HTTP {s.status}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[#f97316]" title={s.endpoint}>
                          {s.endpoint}
                        </div>
                      </div>
                    ))}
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
                      checks: gateResult.checks.map((c) => ({
                        id: c.id,
                        pass: c.pass,
                        value: c.value,
                        limit: c.limit,
                      })),
                      quoteGapBps: gateResult.quoteCheck.gapBps,
                    }}
                  />
                </div>
              )}
            </section>

            {/* Session Decision Log */}
            {decisionLog.length > 0 && (
              <section className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4">
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f4f5f7]">
                  Session Gate &amp; Paper Decision Log ({decisionLog.length})
                </h2>
                <div className="mt-3 overflow-x-auto rounded border border-[#1d2636] bg-[#06080c]">
                  <table className="w-full text-left font-mono text-xs">
                    <thead className="border-b border-[#1d2636] text-[10px] uppercase text-[#7c899e]">
                      <tr>
                        <th className="px-3 py-2">Time</th>
                        <th className="px-3 py-2">Action</th>
                        <th className="px-3 py-2">Token</th>
                        <th className="px-3 py-2">Size</th>
                        <th className="px-3 py-2">Verdict</th>
                        <th className="px-3 py-2">Quote Gap</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1d2636] tabular-nums">
                      {decisionLog.map((d) => (
                        <tr key={d.id}>
                          <td className="px-3 py-2 text-[#7c899e]">{formatDateTimeUtc(d.at)}</td>
                          <td className="px-3 py-2 text-[#a1adbf]">{d.type}</td>
                          <td className="px-3 py-2 font-bold text-[#f4f5f7]">{d.symbol}</td>
                          <td className="px-3 py-2 text-[#a1adbf]">${d.sizeUsd}</td>
                          <td className="px-3 py-2">
                            <span
                              className={
                                d.verdictStatus === "UNLOCKED"
                                  ? "text-[#22c55e]"
                                  : d.verdictStatus === "SIZE_DOWN"
                                  ? "text-[#f59e0b]"
                                  : "text-[#ef4444]"
                              }
                            >
                              {d.verdictStatus}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-[#a1adbf]">
                            {d.gapBps !== null ? `${d.gapBps} bps` : "--"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="grade-panel"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-5"
          >
            <section className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
                    Resolve Real Solana Signature Against Pool Feed
                  </h2>
                  <p className="mt-1 text-xs text-[#a1adbf]">
                    Grades your fill against peer trades in the exact same second, or the prior 1-second candle close when no peer fill occurred.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => loadPoolTrades(poolInput)}
                  disabled={tradesLoading || !poolInput.trim()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded border border-[#2b374d] bg-[#111824] px-3 py-1.5 font-mono text-xs text-[#f4f5f7] hover:border-[#0052FF] disabled:opacity-50"
                >
                  <RefreshIcon className={`h-3.5 w-3.5 ${tradesLoading ? "animate-spin" : ""}`} />
                  <span>Load Live Pool Trades</span>
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runFillGrade(poolInput, sigInput, Number(paidInput || 0));
                }}
                className="grid grid-cols-1 gap-3 lg:grid-cols-12"
              >
                <div className="lg:col-span-4">
                  <label htmlFor="grade-pool" className="block font-mono text-[10px] uppercase text-[#7c899e] mb-1">
                    Solana Pool Address
                  </label>
                  <input
                    id="grade-pool"
                    type="text"
                    value={poolInput}
                    onChange={(e) => setPoolInput(e.target.value)}
                    placeholder="Pool address..."
                    className="w-full min-h-[42px] rounded-md border border-[#2b374d] bg-[#06080c] px-3 py-2 font-mono text-xs text-[#f4f5f7] focus:border-[#0052FF] focus:outline-none"
                  />
                </div>
                <div className="lg:col-span-5">
                  <label htmlFor="grade-sig" className="block font-mono text-[10px] uppercase text-[#7c899e] mb-1">
                    Transaction Signature
                  </label>
                  <input
                    id="grade-sig"
                    type="text"
                    value={sigInput}
                    onChange={(e) => setSigInput(e.target.value)}
                    placeholder="Solana tx signature from pool feed..."
                    className="w-full min-h-[42px] rounded-md border border-[#2b374d] bg-[#06080c] px-3 py-2 font-mono text-xs text-[#f4f5f7] focus:border-[#0052FF] focus:outline-none"
                  />
                </div>
                <div className="lg:col-span-3 flex items-end gap-2">
                  <div className="flex-1">
                    <label htmlFor="grade-paid" className="block font-mono text-[10px] uppercase text-[#7c899e] mb-1">
                      Paid USD (opt.)
                    </label>
                    <input
                      id="grade-paid"
                      type="number"
                      step="any"
                      value={paidInput}
                      onChange={(e) => setPaidInput(e.target.value)}
                      placeholder="Auto"
                      className="w-full min-h-[42px] rounded-md border border-[#2b374d] bg-[#06080c] px-3 py-2 font-mono text-xs text-[#f4f5f7] focus:border-[#0052FF] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={gradeLoading}
                    className="min-h-[42px] rounded-md border border-[#f97316] bg-[#f97316] px-4 py-2 font-mono text-xs font-bold text-[#06080c] hover:opacity-90 disabled:opacity-50"
                  >
                    {gradeLoading ? "Grading..." : "Grade Fill"}
                  </button>
                </div>
              </form>

              {gradeError && (
                <div
                  role="alert"
                  className="rounded-md border border-[#ef4444]/50 bg-[#ef4444]/10 px-4 py-3 font-mono text-xs text-[#fca5a5]"
                >
                  {gradeError}
                </div>
              )}

              {/* Graded Result */}
              {gradeResult && gradeResult.graded && (
                <div className="grid grid-cols-1 gap-5 border-t border-[#1d2636] pt-5 lg:grid-cols-12">
                  <div className="space-y-4 lg:col-span-7">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 font-mono tabular-nums">
                      <div className="rounded-md border border-[#1d2636] bg-[#06080c] p-3.5">
                        <div className="text-[10px] uppercase text-[#7c899e]">Execution Grade</div>
                        <div
                          className={`mt-1 text-3xl font-bold ${
                            gradeResult.graded.grade === "A"
                              ? "text-[#22c55e]"
                              : gradeResult.graded.grade === "B"
                              ? "text-[#f97316]"
                              : gradeResult.graded.grade === "C"
                              ? "text-[#f59e0b]"
                              : "text-[#ef4444]"
                          }`}
                        >
                          {gradeResult.graded.ok ? `Grade ${gradeResult.graded.grade}` : "N/A"}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#a1adbf]">
                          {gradeResult.graded.ok
                            ? formatFillBps(gradeResult.graded.bps)
                            : gradeResult.graded.reason}
                        </div>
                      </div>

                      <div className="rounded-md border border-[#1d2636] bg-[#06080c] p-3.5">
                        <div className="text-[10px] uppercase text-[#7c899e]">Reference Price</div>
                        <div className="mt-1 text-lg font-bold text-[#93c5fd]">
                          {formatPriceUsd(gradeResult.graded.reference)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#a1adbf]">
                          {gradeResult.graded.source === "peer_trades_same_second"
                            ? `${gradeResult.graded.peerTrades} peer trade(s) in same second`
                            : "Prior 1-second candle close"}
                        </div>
                      </div>

                      <div className="rounded-md border border-[#1d2636] bg-[#06080c] p-3.5">
                        <div className="text-[10px] uppercase text-[#7c899e]">Onchain Tx</div>
                        <div className="mt-1 truncate text-xs font-semibold text-[#f4f5f7]">
                          {shortAddress(gradeResult.sig, 8, 6)}
                        </div>
                        <div className="mt-1.5 flex items-center gap-2 text-[11px]">
                          {gradeResult.txUrl && (
                            <a
                              href={gradeResult.txUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#93c5fd] hover:underline"
                            >
                              <span>Orb Tx</span>
                              <ExternalLinkIcon className="h-3 w-3" />
                            </a>
                          )}
                          {gateResult?.token && (
                            <a
                              href={orbTokenUrl(gateResult.token)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#fb923c] hover:underline"
                            >
                              <span>Orb Token</span>
                              <ExternalLinkIcon className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>

                    <GradeCandleSvg gradeData={gradeResult} />

                    {gradeResult.candleDisclaimer && (
                      <p className="rounded border border-[#1d2636] bg-[#06080c] px-3 py-2 font-mono text-[11px] text-[#a1adbf]">
                        {gradeResult.candleDisclaimer}
                      </p>
                    )}

                    <DeskBrainPanel
                      mode="grade"
                      subject={`${gradeResult.symbol || "FILL"} (${gradeResult.sig.slice(0, 6)})`}
                      facts={{
                        pool: gradeResult.pool,
                        grade: gradeResult.graded.grade,
                        bps: gradeResult.graded.bps,
                        referencePriceUsd: gradeResult.graded.reference,
                        referenceSource: gradeResult.graded.source,
                        peerTradesInSameSecond: gradeResult.graded.peerTrades,
                        candleResolution: gradeResult.candleResolution,
                      }}
                    />
                  </div>

                  {/* SVG Share Card Preview */}
                  <div className="space-y-3 rounded-md border border-[#1d2636] bg-[#06080c] p-4 lg:col-span-5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
                        SVG Share Card
                      </span>
                      <span className="font-mono text-[11px] text-[#86efac]">
                        Data by CoinGecko API
                      </span>
                    </div>

                    {shareCardUrl ? (
                      <>
                        <div className="overflow-hidden rounded border border-[#1d2636] bg-[#06080c]">
                          <img
                            src={shareCardUrl}
                            alt={`Graded fill SVG card for ${gradeResult.symbol}`}
                            width={1200}
                            height={675}
                            className="block h-auto w-full"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={shareCardUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded border border-[#f97316] bg-[#f97316] px-3 py-1.5 font-mono text-xs font-bold text-[#06080c]"
                          >
                            <DownloadIcon className="h-3.5 w-3.5" />
                            <span>Open SVG</span>
                          </a>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(
                                  `${window.location.origin}${shareCardUrl}`
                                );
                                setCopiedCard(true);
                                setTimeout(() => setCopiedCard(false), 1400);
                              } catch {
                                // Clipboard unavailable
                              }
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded border border-[#2b374d] bg-[#111824] px-3 py-1.5 font-mono text-xs text-[#f4f5f7] hover:border-[#f97316]"
                          >
                            <CopyIcon className="h-3.5 w-3.5" />
                            <span>{copiedCard ? "Copied URL" : "Copy Card URL"}</span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="font-mono text-xs text-[#7c899e]">
                        Share card generates once a valid reference price exists for the fill.
                      </p>
                    )}

                    <SourceRequestBadge
                      endpoint={`/api/grade?pool=${shortAddress(gradeResult.pool, 5, 4)}&sig=${shortAddress(gradeResult.sig, 5, 4)}`}
                      poolUrl={gradeResult.poolUrl}
                      label="Grade API"
                    />
                  </div>
                </div>
              )}

              {/* Live Pool Trades Picker */}
              {poolTrades.length > 0 && (
                <div className="border-t border-[#1d2636] pt-4">
                  <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#93c5fd]">
                    Live Pool Trades Feed ({poolTrades.length} recent signatures)
                  </div>
                  <div className="mt-2 max-h-72 overflow-y-auto rounded-md border border-[#1d2636] bg-[#06080c]">
                    <table className="w-full text-left font-mono text-xs">
                      <thead className="sticky top-0 border-b border-[#1d2636] bg-[#06080c] text-[10px] uppercase text-[#7c899e]">
                        <tr>
                          <th className="px-3 py-2">Side</th>
                          <th className="px-3 py-2">Signature</th>
                          <th className="px-3 py-2 text-right">Price</th>
                          <th className="px-3 py-2 text-right">Volume</th>
                          <th className="px-3 py-2">Timestamp</th>
                          <th className="px-3 py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1d2636] tabular-nums">
                        {poolTrades.map((tr) => (
                          <tr key={tr.signature} className="hover:bg-[#0b0f16]">
                            <td className="px-3 py-2">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                  tr.kind === "buy"
                                    ? "border-[#22c55e]/50 bg-[#22c55e]/15 text-[#86efac]"
                                    : "border-[#ef4444]/50 bg-[#ef4444]/15 text-[#fca5a5]"
                                }`}
                              >
                                {tr.kind}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-[#f4f5f7]">
                              {shortAddress(tr.signature, 7, 6)}
                            </td>
                            <td className="px-3 py-2 text-right text-[#f4f5f7]">
                              {formatPriceUsd(tr.priceUsd)}
                            </td>
                            <td className="px-3 py-2 text-right text-[#a1adbf]">
                              {formatCompactUsd(tr.volumeUsd)}
                            </td>
                            <td className="px-3 py-2 text-[#7c899e]">
                              {formatDateTimeUtc(tr.timestamp)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setSigInput(tr.signature);
                                  setPaidInput("");
                                  runFillGrade(poolInput, tr.signature);
                                }}
                                className="rounded border border-[#f97316]/60 bg-[#f97316]/15 px-2.5 py-1 text-[11px] font-bold text-[#fb923c] hover:bg-[#f97316] hover:text-[#06080c]"
                              >
                                Grade Fill
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Persisted Recent Graded Fills */}
              {recentFills.length > 0 && (
                <div className="border-t border-[#1d2636] pt-4">
                  <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
                    Recent Graded Fills (Persisted in data/fills.json)
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 font-mono text-xs">
                    {recentFills.slice(0, 6).map((rf) => (
                      <button
                        key={rf.id}
                        type="button"
                        onClick={() => {
                          setPoolInput(rf.pool);
                          setSigInput(rf.sig);
                          runFillGrade(rf.pool, rf.sig);
                        }}
                        className="flex items-center justify-between gap-2 rounded border border-[#1d2636] bg-[#06080c] px-3 py-2 text-left hover:border-[#f97316]"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#f4f5f7]">
                            {rf.symbol || "SOL-POOL"}
                          </div>
                          <div className="truncate text-[11px] text-[#7c899e]">
                            {shortAddress(rf.sig, 6, 5)}, {formatFillBps(rf.bps)}
                          </div>
                        </div>
                        <span className="shrink-0 rounded border border-[#f97316]/60 bg-[#f97316]/15 px-2 py-0.5 font-bold text-[#fb923c]">
                          {rf.grade || "--"}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
