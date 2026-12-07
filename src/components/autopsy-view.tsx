"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ExternalLinkIcon, RefreshIcon } from "./icons";
import { AttributionBanner, SourceRequestBadge } from "./source-badge";
import { DeskBrainPanel } from "./desk-brain-panel";
import { Premium3DStage } from "./visuals";
import {
  formatBotReason,
  formatCompactUsd,
  formatDateTimeUtc,
  formatDurationCompact,
  formatPriceUsd,
  shortAddress,
} from "./format";
import { orbAddressUrl, orbTokenUrl } from "@/lib/orb";
import {
  AutopsyDetailData,
  AutopsyTokenSummary,
} from "@/lib/study-schemas";

const STATUS_BADGE: Record<AutopsyTokenSummary["deadStatus"], string> = {
  DRAINED: "border-[#ef4444]/60 bg-[#ef4444]/15 text-[#fca5a5]",
  COLLAPSED: "border-[#f97316]/60 bg-[#f97316]/15 text-[#fb923c]",
  THIN: "border-[#f59e0b]/60 bg-[#f59e0b]/15 text-[#fcd34d]",
  ACTIVE: "border-[#22c55e]/50 bg-[#22c55e]/15 text-[#86efac]",
};

function AutopsyPriceSvg({
  detail,
  progressSec,
}: {
  detail: AutopsyDetailData;
  progressSec: number;
}) {
  const candles = detail.timelineCandles;
  const width = 680;
  const height = 200;
  const padX = 16;
  const padY = 18;

  if (candles.length < 2) {
    return (
      <div className="flex h-[200px] items-center justify-center rounded border border-[#1d2636] bg-[#06080c] font-mono text-xs text-[#7c899e]">
        Sparse OHLCV history upstream. See live reserve and trade exit timestamps below.
      </div>
    );
  }

  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const maxP = Math.max(...highs, 1e-12);
  const minP = Math.min(...lows);
  const spanP = Math.max(maxP - minP, maxP * 0.05, 1e-12);
  const maxVol = Math.max(...candles.map((c) => c.volumeUsd), 1);

  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = candles.map((c, idx) => {
    const x = padX + (idx / Math.max(1, candles.length - 1)) * innerW;
    const y = padY + (1 - (c.close - minP) / spanP) * innerH;
    return { x, y, c };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L${points[points.length - 1].x.toFixed(1)},${(
    height - padY
  ).toFixed(1)} L${points[0].x.toFixed(1)},${(height - padY).toFixed(1)} Z`;

  const ratio = Math.max(0, Math.min(1, progressSec / 30));
  const playX = padX + ratio * innerW;
  const activeIdx = Math.min(
    points.length - 1,
    Math.max(0, Math.round(ratio * (points.length - 1)))
  );
  const activePoint = points[activeIdx];

  return (
    <div className="relative overflow-hidden rounded border border-[#1d2636] bg-[#06080c] p-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[200px] w-full"
        role="img"
        aria-label={`${detail.token.symbol} 30-second autopsy price and volume curve`}
      >
        <defs>
          <linearGradient id="autopsyAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ef4444" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#ef4444" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75].map((f) => {
          const gy = padY + f * innerH;
          return (
            <line
              key={f}
              x1={padX}
              y1={gy}
              x2={width - padX}
              y2={gy}
              stroke="#1d2636"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
          );
        })}

        {points.map((p, idx) => {
          const barH = Math.max(2, (p.c.volumeUsd / maxVol) * (innerH * 0.45));
          const barW = Math.max(2, innerW / candles.length - 1.5);
          return (
            <rect
              key={idx}
              x={p.x - barW / 2}
              y={height - padY - barH}
              width={barW}
              height={barH}
              fill={idx <= activeIdx ? "#0052FF" : "#1d2636"}
              opacity={0.55}
            />
          );
        })}

        <path d={areaPath} fill="url(#autopsyAreaGrad)" />
        <path d={linePath} fill="none" stroke="#ef4444" strokeWidth="2" />

        <line
          x1={playX}
          y1={padY - 4}
          x2={playX}
          y2={height - padY + 4}
          stroke="#f97316"
          strokeWidth="1.5"
          strokeDasharray="3 2"
        />
        {activePoint && (
          <circle
            cx={activePoint.x}
            cy={activePoint.y}
            r="4.5"
            fill="#f97316"
            stroke="#06080c"
            strokeWidth="1.5"
          />
        )}
      </svg>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 px-2 font-mono text-[10px] text-[#a1adbf] tabular-nums">
        <span>
          Cursor:{" "}
          {activePoint ? formatPriceUsd(activePoint.c.close) : "--"}{" "}
          {activePoint ? `(${formatDateTimeUtc(new Date(activePoint.c.timestamp).toISOString())})` : ""}
        </span>
        <span className="text-[#86efac]">Data by CoinGecko API</span>
      </div>
    </div>
  );
}

export function AutopsyView({
  initialTokens,
  initialDetail,
  initialGenerated,
  selectedPool,
  embedded = false,
}: {
  initialTokens: AutopsyTokenSummary[];
  initialDetail: AutopsyDetailData | null;
  initialGenerated: string;
  selectedPool?: string | null;
  embedded?: boolean;
}) {
  const [tokens, setTokens] = useState<AutopsyTokenSummary[]>(initialTokens);
  const [detail, setDetail] = useState<AutopsyDetailData | null>(initialDetail);
  const [statusFilter, setStatusFilter] = useState<"ALL" | AutopsyTokenSummary["deadStatus"]>("ALL");
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [secondMark, setSecondMark] = useState(30);

  useEffect(() => {
    if (!playing) return;
    const interval = setInterval(() => {
      setSecondMark((prev) => {
        if (prev >= 30) {
          setPlaying(false);
          return 30;
        }
        return Number((prev + 0.25).toFixed(2));
      });
    }, 250);
    return () => clearInterval(interval);
  }, [playing]);

  async function selectPool(pool: string, forceRefresh = false) {
    setLoadingDetail(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/study/autopsy/${encodeURIComponent(pool)}${forceRefresh ? "?refresh=true" : ""}`,
        forceRefresh ? { cache: "no-store" } : undefined
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as AutopsyDetailData;
      setDetail(json);
      setSecondMark(30);
      setPlaying(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load token autopsy");
    } finally {
      setLoadingDetail(false);
    }
  }

  useEffect(() => {
    if (selectedPool && selectedPool !== detail?.token.pool) {
      void selectPool(selectedPool);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPool]);

  async function refreshList() {
    setLoadingList(true);
    setError(null);
    try {
      const res = await fetch("/api/study/autopsy?refresh=true", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { tokens: AutopsyTokenSummary[] };
      setTokens(json.tokens);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to refresh pool list");
    } finally {
      setLoadingList(false);
    }
  }

  function startPlayback() {
    setSecondMark(0);
    setPlaying(true);
  }

  const filteredTokens =
    statusFilter === "ALL"
      ? tokens
      : tokens.filter((t) => t.deadStatus === statusFilter);

  const drainedCount = tokens.filter((t) => t.deadStatus === "DRAINED").length;
  const collapsedCount = tokens.filter((t) => t.deadStatus === "COLLAPSED").length;

  return (
    <div className="space-y-4">
      {!embedded && (
        <>
          <AttributionBanner
            generated={initialGenerated}
            subtitle={`Dead-token autopsies: ${drainedCount} drained, ${collapsedCount} collapsed`}
          />

          <motion.div
            initial={{ opacity: 1, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden rounded-lg border border-[#1d2636] bg-[#0b0f16] grid grid-cols-1 items-center gap-4 p-4 sm:p-5 lg:grid-cols-12"
          >
            <div className="space-y-1.5 lg:col-span-8">
              <h1 className="text-xl font-bold tracking-tight text-[#f4f5f7] sm:text-2xl">
                30-Second Dead-Token Autopsy Cards
              </h1>
              <p className="text-xs leading-relaxed text-[#a1adbf] sm:text-sm">
                Inspect peak liquidity estimates, first observed exit sells, drawdown timestamps, and who left first across {tokens.length} tracked launches.
              </p>
            </div>
            <div className="lg:col-span-4">
              <Premium3DStage
                src="/illustrations/autopsy-optics.webp"
                alt="Optical prism dissecting token launch lifespans"
                badge="OPTICS"
                caption="30s Launch Replay"
                accent="orange"
                compact
                priority
              />
            </div>
          </motion.div>
        </>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <aside className="min-w-0 rounded-md border border-[#1d2636] bg-[#0b0f16] p-4 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
              Token Graveyard ({filteredTokens.length})
            </h2>
            <button
              type="button"
              onClick={refreshList}
              disabled={loadingList}
              className="inline-flex min-h-[28px] items-center gap-1 rounded border border-[#2b374d] bg-[#111824] px-2.5 py-1 font-mono text-[10px] text-[#a1adbf] hover:border-[#f97316] disabled:opacity-50"
            >
              <RefreshIcon className={`h-3 w-3 ${loadingList ? "animate-spin" : ""}`} />
              <span>Live Reserves</span>
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-1 font-mono text-[10px]">
            {(["ALL", "DRAINED", "COLLAPSED", "THIN", "ACTIVE"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[28px] rounded border px-2.5 py-1 transition-colors ${
                  statusFilter === st
                    ? "border-[#f97316]/60 bg-[#f97316]/15 text-[#fb923c]"
                    : "border-[#1d2636] bg-[#06080c] text-[#a1adbf] hover:text-white"
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="mt-3 max-h-[300px] space-y-2 overflow-y-auto pr-1 lg:max-h-[680px]">
            {filteredTokens.map((t) => {
              const isSelected = detail?.token.pool === t.pool;
              return (
                <button
                  key={t.pool}
                  type="button"
                  onClick={() => selectPool(t.pool)}
                  className={`w-full rounded border p-3 text-left font-mono text-xs transition-colors ${
                    isSelected
                      ? "border-[#f97316] bg-[#111824]"
                      : "border-[#1d2636] bg-[#06080c] hover:border-[#2b374d]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#f4f5f7]">{t.symbol}</span>
                      <span className="text-[10px] text-[#7c899e]">Cohort {t.cohort}</span>
                    </div>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                        STATUS_BADGE[t.deadStatus]
                      }`}
                    >
                      {t.deadStatus}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#a1adbf] tabular-nums">
                    <span>
                      LP:{" "}
                      <span className="text-[#f4f5f7]">
                        {t.reserveUsd < 1
                          ? `$${t.reserveUsd.toFixed(4)}`
                          : formatCompactUsd(t.reserveUsd)}
                      </span>
                    </span>
                    <span>Top1: {(t.top1Share * 100).toFixed(0)}%</span>
                    <span
                      className={
                        (t.priceChange24hPct ?? 0) < 0 ? "text-[#ef4444]" : "text-[#22c55e]"
                      }
                    >
                      {t.priceChange24hPct !== null
                        ? `${t.priceChange24hPct >= 0 ? "+" : ""}${t.priceChange24hPct.toFixed(1)}%`
                        : "--"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        <section className="min-w-0 rounded-md border border-[#1d2636] bg-[#0b0f16] p-5 lg:col-span-8">
          {error && (
            <p className="mb-3 rounded border border-[#ef4444]/40 bg-[#ef4444]/10 px-3 py-2 font-mono text-xs text-[#fca5a5]">
              {error}
            </p>
          )}

          {loadingDetail && (
            <div className="mb-3 rounded border border-[#f97316]/40 bg-[#f97316]/10 px-3 py-2 font-mono text-xs text-[#fb923c]">
              Loading live CoinGecko pool OHLCV &amp; trades for autopsy card...
            </div>
          )}

          {!detail ? (
            <div className="py-16 text-center font-mono text-xs text-[#7c899e]">
              Select a token from the graveyard to run its 30-second autopsy card.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1d2636] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${
                        STATUS_BADGE[detail.token.deadStatus]
                      }`}
                    >
                      {detail.token.deadStatus}
                    </span>
                    <span className="rounded border border-[#0052FF]/50 bg-[#0052FF]/15 px-2 py-0.5 font-mono text-[10px] text-[#93c5fd]">
                      Cohort {detail.token.cohort}
                    </span>
                    <span className="rounded border border-[#22c55e]/40 bg-[#22c55e]/10 px-2 py-0.5 font-mono text-[10px] text-[#86efac]">
                      {detail.attribution}
                    </span>
                  </div>
                  <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#f4f5f7]">
                    {detail.token.symbol} 30-Second Autopsy Card
                  </h2>
                  <p className="mt-1 font-mono text-[11px] text-[#7c899e]">
                    Pool: {detail.token.pool} | Created {formatDateTimeUtc(detail.token.created)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => (playing ? setPlaying(false) : startPlayback())}
                    className="rounded border border-[#f97316] bg-[#f97316] px-3 py-1.5 font-mono text-xs font-bold text-[#06080c] hover:opacity-90"
                  >
                    {playing ? `Pause (${Math.round(secondMark)}s)` : "Play 30s Card"}
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPool(detail.token.pool, true)}
                    disabled={loadingDetail}
                    className="rounded border border-[#2b374d] bg-[#111824] px-2.5 py-1.5 font-mono text-xs text-[#f4f5f7] hover:border-[#f97316]"
                  >
                    Refresh
                  </button>
                  <a
                    href={`/api/autopsy/${encodeURIComponent(detail.token.pool)}.svg`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded border border-[#2b374d] bg-[#111824] px-2.5 py-1.5 font-mono text-xs text-[#fb923c] hover:border-[#f97316]"
                  >
                    <span>SVG Card</span>
                    <ExternalLinkIcon className="h-3 w-3" />
                  </a>
                  <a
                    href={orbTokenUrl(detail.token.token)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded border border-[#2b374d] bg-[#111824] px-2.5 py-1.5 font-mono text-xs text-[#93c5fd] hover:border-[#0052FF]"
                  >
                    <span>Orb Token</span>
                    <ExternalLinkIcon className="h-3 w-3" />
                  </a>
                  {detail.token.poolUrl && (
                    <a
                      href={detail.token.poolUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-[#2b374d] bg-[#111824] px-2.5 py-1.5 font-mono text-xs text-[#93c5fd] hover:border-[#0052FF]"
                    >
                      <span>Pool</span>
                      <ExternalLinkIcon className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 font-mono tabular-nums">
                <div className="rounded border border-[#1d2636] bg-[#06080c] p-3.5">
                  <div className="text-[10px] uppercase tracking-wider text-[#7c899e]">
                    Liquidity Peak (Est.)
                  </div>
                  <div className="mt-1 text-lg font-bold text-[#f97316]">
                    {formatCompactUsd(detail.vitals.liquidityPeakEstUsd)}
                  </div>
                  <div className="mt-1 text-[11px] text-[#a1adbf]">
                    Now:{" "}
                    {detail.vitals.currentReserveUsd < 1
                      ? `$${detail.vitals.currentReserveUsd.toFixed(6)}`
                      : formatCompactUsd(detail.vitals.currentReserveUsd)}
                  </div>
                </div>

                <div className="rounded border border-[#1d2636] bg-[#06080c] p-3.5">
                  <div className="text-[10px] uppercase tracking-wider text-[#7c899e]">
                    First Exit (Trades)
                  </div>
                  <div className="mt-1 text-lg font-bold text-[#f4f5f7]">
                    {detail.firstExit
                      ? `${formatDurationCompact(detail.firstExit.minutesSinceLaunch)} post-launch`
                      : "No recent sells"}
                  </div>
                  <div className="mt-1 truncate text-[11px] text-[#a1adbf]">
                    {detail.firstExit ? (
                      <>
                        {shortAddress(detail.firstExit.sellerAddress, 4, 4)} ({formatCompactUsd(detail.firstExit.volumeUsd)})
                      </>
                    ) : (
                      "Trades stream empty"
                    )}
                  </div>
                </div>

                <div className="rounded border border-[#1d2636] bg-[#06080c] p-3.5">
                  <div className="text-[10px] uppercase tracking-wider text-[#7c899e]">
                    When It Died
                  </div>
                  <div className="mt-1 text-lg font-bold text-[#ef4444]">
                    {detail.vitals.lifespanMinutes !== null
                      ? `${formatDurationCompact(detail.vitals.lifespanMinutes)} lifespan`
                      : detail.token.deadStatus === "ACTIVE"
                      ? "Still trading"
                      : "Collapsed"}
                  </div>
                  <div className="mt-1 text-[11px] text-[#a1adbf]">
                    {detail.vitals.whenItDied
                      ? formatDateTimeUtc(detail.vitals.whenItDied)
                      : detail.vitals.causeLabel}
                  </div>
                </div>

                <div className="min-w-0 rounded border border-[#1d2636] bg-[#06080c] p-3.5">
                  <div className="text-[10px] uppercase tracking-wider text-[#7c899e]">
                    Who Left First
                  </div>
                  <div className="mt-1 truncate text-base font-bold text-[#22c55e] xl:text-lg">
                    {detail.whoLeftFirst[0]
                      ? shortAddress(detail.whoLeftFirst[0].address, 5, 4)
                      : "--"}
                  </div>
                  <div className="mt-1 text-[11px] text-[#a1adbf]">
                    {detail.whoLeftFirst[0]
                      ? `Realized ${formatCompactUsd(detail.whoLeftFirst[0].realizedPnl)}, ${
                          detail.whoLeftFirst[0].fullExit ? "0 bal left" : "partial"
                        }`
                      : "No tracked exits"}
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <AutopsyPriceSvg detail={detail} progressSec={secondMark} />

                <div className="rounded border border-[#1d2636] bg-[#06080c] p-3">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="text-[#f97316] font-semibold">
                      30s Timeline Scrubber ({secondMark.toFixed(1)}s / 30.0s)
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={30}
                      step={0.5}
                      value={secondMark}
                      onChange={(e) => {
                        setPlaying(false);
                        setSecondMark(Number(e.target.value));
                      }}
                      aria-label="Scrub 30-second autopsy card timeline"
                      className="w-48 accent-[#f97316]"
                    />
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-5">
                    {detail.timelineEvents.map((ev) => {
                      const reached = secondMark >= ev.secondMark;
                      return (
                        <button
                          key={ev.phase}
                          type="button"
                          onClick={() => {
                            setPlaying(false);
                            setSecondMark(ev.secondMark);
                          }}
                          className={`rounded border p-2 text-left font-mono transition-colors ${
                            reached
                              ? "border-[#f97316]/60 bg-[#111824]"
                              : "border-[#1d2636] bg-[#0b0f16] opacity-60"
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="font-bold text-[#f97316]">{ev.secondMark}s</span>
                            <span className="text-[#7c899e]">{ev.phase}</span>
                          </div>
                          <div className="mt-1 text-[11px] font-semibold text-[#f4f5f7]">
                            {ev.title}
                          </div>
                          <div className="mt-0.5 font-sans text-[11px] leading-snug text-[#a1adbf]">
                            {ev.detail}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
                    Who Left First &amp; Top Exit Ledger ({detail.whoLeftFirst.length} tracked wallets)
                  </h3>
                  {detail.firstExit?.txUrl && (
                    <a
                      href={detail.firstExit.txUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[11px] text-[#93c5fd] hover:underline"
                    >
                      <span>First Exit (Orb Tx)</span>
                      <ExternalLinkIcon className="h-3 w-3" />
                    </a>
                  )}
                </div>

                <div className="mt-2 overflow-x-auto rounded border border-[#1d2636] bg-[#06080c]">
                  <table className="w-full text-left font-mono text-xs">
                    <thead className="border-b border-[#1d2636] text-[10px] uppercase text-[#7c899e]">
                      <tr>
                        <th className="px-3 py-2">Wallet</th>
                        <th className="px-3 py-2 text-right">Realized PnL</th>
                        <th className="px-3 py-2 text-right">Buys / Sells</th>
                        <th className="px-3 py-2">Exit Status</th>
                        <th className="px-3 py-2">Earliest Observed Sell</th>
                        <th className="px-3 py-2">Flag</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1d2636] tabular-nums">
                      {detail.whoLeftFirst.map((w) => (
                        <tr key={w.address} className="hover:bg-[#0b0f16]">
                          <td className="px-3 py-2">
                            <span className="inline-flex items-center gap-1.5">
                              <Link
                                href={`/audit?tab=rank&wallet=${encodeURIComponent(w.address)}`}
                                className="inline-flex min-h-[28px] items-center text-[#93c5fd] hover:text-[#f97316] hover:underline"
                              >
                                {shortAddress(w.address, 5, 4)}
                              </Link>
                              <a
                                href={orbAddressUrl(w.address)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10px] text-[#7c899e] hover:text-[#93c5fd] hover:underline"
                                title="Inspect wallet on Orb"
                              >
                                Orb
                              </a>
                            </span>
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-bold ${
                              w.bot
                                ? "text-[#fcd34d]"
                                : w.realizedPnl > 0
                                ? "text-[#22c55e]"
                                : "text-[#7c899e]"
                            }`}
                          >
                            {formatCompactUsd(w.realizedPnl)}
                          </td>
                          <td className="px-3 py-2 text-right text-[#a1adbf]">
                            {w.buys} / {w.sells}
                          </td>
                          <td className="px-3 py-2">
                            {w.fullExit ? (
                              <span className="rounded border border-[#ef4444]/40 bg-[#ef4444]/10 px-1.5 py-0.5 text-[10px] text-[#fca5a5]">
                                FULL EXIT (0 BAL)
                              </span>
                            ) : (
                              <span className="text-[#7c899e]">Holding remnant</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-[#a1adbf]">
                            {w.earliestObservedSellAt ? (
                              <span className="inline-flex items-center gap-1.5">
                                <span>{formatDateTimeUtc(w.earliestObservedSellAt)}</span>
                                {w.earliestSellTxUrl && (
                                  <a
                                    href={w.earliestSellTxUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#93c5fd] hover:underline"
                                  >
                                    Orb Tx
                                  </a>
                                )}
                              </span>
                            ) : (
                              <span className="text-[#7c899e]">Pre-window top trader</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {w.bot ? (
                              <span className="rounded border border-[#f59e0b]/60 bg-[#f59e0b]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#fcd34d]">
                                BOT: {w.botReasons.map(formatBotReason).join(", ")}
                              </span>
                            ) : (
                              <span className="text-[#86efac]">CLEAN</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-1.5 border-t border-[#1d2636] pt-3">
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#7c899e]">
                  Source Requests ({detail.attribution})
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {detail.sourceRequests.map((req) => (
                    <div
                      key={req.label}
                      className="rounded border border-[#1d2636] bg-[#06080c] px-2.5 py-2 font-mono text-[10px]"
                    >
                      <div className="flex items-center justify-between text-[#a1adbf]">
                        <span>{req.label}</span>
                        <span className="text-[#86efac]">HTTP {req.status}</span>
                      </div>
                      <div className="mt-0.5 truncate text-[#f97316]" title={req.endpoint}>
                        {req.endpoint}
                      </div>
                    </div>
                  ))}
                </div>
                <SourceRequestBadge
                  endpoint={`/api/study/autopsy/${detail.token.pool}`}
                  poolUrl={detail.token.poolUrl}
                  label="Autopsy API"
                />
              </div>

              <div className="rounded-lg border border-[#1d2636] bg-[#06080c] p-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-2 font-mono text-xs">
                  <span className="font-bold uppercase tracking-wider text-[#f97316]">
                    3D Shareable Autopsy Card
                  </span>
                  <a
                    href={`/api/autopsy/${encodeURIComponent(detail.token.pool)}.svg`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#93c5fd] hover:underline"
                  >
                    <span>Open Standalone SVG</span>
                    <ExternalLinkIcon className="h-3 w-3" />
                  </a>
                </div>
                <div className="overflow-hidden rounded-md border border-[#1d2636] transition-transform duration-300 hover:[transform:perspective(1100px)_rotateY(-1.5deg)_rotateX(1deg)]">
                  <img
                    src={`/api/autopsy/${encodeURIComponent(detail.token.pool)}.svg`}
                    alt={`${detail.token.symbol} 3D autopsy card`}
                    width={960}
                    height={540}
                    className="block h-auto w-full"
                  />
                </div>
              </div>

              <DeskBrainPanel
                mode="autopsy"
                subject={detail.token.symbol}
                facts={{
                  deadStatus: detail.token.deadStatus,
                  cohort: detail.token.cohort,
                  liquidityPeakEstUsd: detail.vitals.liquidityPeakEstUsd,
                  currentReserveUsd: detail.vitals.currentReserveUsd,
                  drawdownFromPeakPct: detail.vitals.drawdownFromPeakPct,
                  lifespanMinutes: detail.vitals.lifespanMinutes,
                  top1Share: detail.token.top1Share,
                  top5Share: detail.token.top5Share,
                  firstExitMinutes: detail.firstExit?.minutesSinceLaunch ?? null,
                }}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
