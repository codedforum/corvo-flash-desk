"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { AttributionBanner } from "./source-badge";
import { MotionReveal, Premium3DStage } from "./visuals";
import { StudyView } from "./study-view";
import { AutopsyView } from "./autopsy-view";
import { RefreshIcon } from "./icons";
import { formatCompactUsd, formatRatioPct } from "./format";
import {
  AutopsyDetailData,
  AutopsyTokenSummary,
  StudyMatrixData,
  StudyOverviewData,
} from "@/lib/study-schemas";
import type { PublicStudyEngineTelemetry } from "@/lib/study-sync";

export type ResearchViewTab = "matrix" | "autopsy" | "analytics";

export function ResearchLabView({
  overview,
  matrixData,
  autopsyTokens,
  autopsyDetail,
  initialEngine,
  initialView,
  initialPool,
}: {
  overview: StudyOverviewData;
  matrixData: StudyMatrixData;
  autopsyTokens: AutopsyTokenSummary[];
  autopsyDetail: AutopsyDetailData | null;
  initialEngine: PublicStudyEngineTelemetry;
  initialView: ResearchViewTab;
  initialPool?: string | null;
}) {
  const router = useRouter();
  const [view, setView] = useState<ResearchViewTab>(initialView);
  const [selectedPool, setSelectedPool] = useState<string | null>(
    initialPool ?? autopsyDetail?.token.pool ?? null
  );
  const [engine, setEngine] = useState<PublicStudyEngineTelemetry>(initialEngine);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  function switchView(nextView: ResearchViewTab, poolOverride?: string | null) {
    setView(nextView);
    const nextPool = poolOverride ?? selectedPool;
    if (poolOverride) {
      setSelectedPool(poolOverride);
    }
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("view", nextView);
      if (nextView === "autopsy" && nextPool) {
        url.searchParams.set("pool", nextPool);
      } else if (nextView !== "autopsy") {
        url.searchParams.delete("pool");
      }
      window.history.replaceState({}, "", url.pathname + url.search);
    }
  }

  async function refreshEngineSnapshot() {
    setSyncing(true);
    setSyncNote(null);
    try {
      const res = await fetch("/api/study/engine", {
        method: "POST",
        cache: "no-store",
      });
      if (res.ok) {
        const next = (await res.json()) as PublicStudyEngineTelemetry & { triggered?: boolean };
        setEngine(next);
        router.refresh();
        if (next.triggered === false) {
          setSyncNote("Showing the latest snapshot. The engine refreshes on its own schedule.");
        }
      } else if (res.status === 429) {
        setSyncNote("Too many refreshes. Try again in a minute.");
      } else {
        setSyncNote("Sync is unavailable right now. Showing the last snapshot.");
      }
    } catch {
      // A dropped connection leaves the last snapshot on screen instead of throwing.
      setSyncNote("Could not reach the server. Showing the last snapshot.");
    } finally {
      setSyncing(false);
    }
  }

  const concentrationSample = overview.tokensWithData
    .filter((t) => t.top1Share > 0)
    .slice(0, 60);

  const ageLabel =
    engine.ageMinutes < 2
      ? "Synced just now"
      : engine.ageMinutes < 120
      ? `Synced ${engine.ageMinutes}m ago`
      : `Synced ${Math.round(engine.ageMinutes / 60)}h ago`;

  const maxBucket = Math.max(
    1,
    ...overview.analytics.concentrationBuckets.map((b) => b.count)
  );

  return (
    <div className="space-y-4">
      <AttributionBanner
        generated={overview.generated}
        subtitle={`Live Solana Launch Lab | ${overview.counts.tokensWithTraderData} ledgered launches | ${overview.counts.cleanWallets.toLocaleString("en-US")} clean wallets`}
      />

      <motion.section
        initial={{ opacity: 1, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="overflow-hidden rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4 sm:p-5"
      >
        <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
          <div className="min-w-0 space-y-2.5 lg:col-span-8">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#f97316]/35 bg-[#f97316]/10 px-2.5 py-0.5 font-semibold uppercase tracking-wider text-[#fb923c]">
                {overview.counts.tokensWithTraderData} Ledgered Launches ({overview.counts.totalTokensPolled} Polled)
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-semibold uppercase tracking-wider ${
                  engine.liveEngineConnected
                    ? "border-[#22c55e]/40 bg-[#22c55e]/10 text-[#86efac]"
                    : "border-[#2b374d] bg-[#111824] text-[#a1adbf]"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    engine.liveEngineConnected ? "bg-[#22c55e] animate-pulse" : "bg-[#7c899e]"
                  }`}
                />
                {engine.liveEngineConnected ? "Live Collector Active" : "Local Snapshot"} | {ageLabel}
              </span>
            </div>

            <h1 className="text-xl font-bold tracking-tight text-[#f4f5f7] sm:text-2xl">
              Solana Launch Lab: Cohorts, Survival Analytics &amp; 30s Autopsies
            </h1>
            <p className="text-xs leading-relaxed text-[#a1adbf] sm:text-sm">
              Across {overview.counts.tokensWithTraderData} launches with CoinGecko top-trader ledgers (
              {overview.counts.rawTraderRows.toLocaleString("en-US")} wallet rows),{" "}
              <span className="font-semibold text-[#f4f5f7]">
                {formatRatioPct(overview.headline.oneHitShare, 1)} of winning wallets scored on 1 token only
              </span>
              . Track repeat survival, infrastructure bot distortion, or step through 30-second pool drawdowns.
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-0.5 font-mono text-xs">
              <button
                type="button"
                onClick={refreshEngineSnapshot}
                disabled={syncing}
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded border border-[#2b374d] bg-[#111824] px-3 py-1 text-[11px] font-semibold text-[#f4f5f7] hover:border-[#f97316] disabled:opacity-50"
              >
                <RefreshIcon className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                <span>{syncing ? "Syncing Engine..." : "Sync Live Data"}</span>
              </button>
              {syncNote ? (
                <span role="status" className="text-[11px] text-[#a1adbf]">
                  {syncNote}
                </span>
              ) : null}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- CSV download from an API route, not a page */}
              <a
                href="/api/study/export?format=csv"
                download
                className="inline-flex min-h-[32px] items-center rounded border border-[#1d2636] bg-[#06080c] px-3 py-1 text-[11px] text-[#93c5fd] hover:border-[#0052FF]"
              >
                Export CSV
              </a>
              <a
                href="/api/study/export?format=json"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[32px] items-center rounded border border-[#1d2636] bg-[#06080c] px-3 py-1 text-[11px] text-[#a1adbf] hover:text-[#f4f5f7]"
              >
                JSON Feed
              </a>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-4">
            <Premium3DStage
              src={
                view === "autopsy"
                  ? "/illustrations/autopsy-optics.webp"
                  : "/illustrations/study-matrix-3d.webp"
              }
              alt="Solana cohort persistence and drawdown optics"
              badge={view === "autopsy" ? "OPTICS" : view === "analytics" ? "SURVIVAL" : "MATRIX"}
              caption={
                view === "autopsy"
                  ? "30s Launch Replay"
                  : view === "analytics"
                  ? "Persistence & Concentration"
                  : "Cross-Cohort Persistence"
              }
              accent="orange"
              compact
              priority
            />
          </div>
        </div>

        {/* Cohort A/B/C Persistence Summary Strip */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3 font-mono tabular-nums">
          {overview.cohorts.map((c) => {
            const winRate = c.cleanWallets > 0 ? (c.winners / c.cleanWallets) * 100 : 0;
            return (
              <div
                key={c.cohort}
                className="corvo-card-interactive rounded border border-[#1d2636] bg-[#06080c] px-3 py-2.5 hover:border-[#2b374d]"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#f97316]">{c.label}</span>
                  <span className="text-[10px] text-[#7c899e]">
                    {c.tokenCount} tokens
                  </span>
                </div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="text-sm font-bold text-[#f4f5f7]">
                    {c.winners}/{c.cleanWallets} winners ({winRate.toFixed(1)}%)
                  </span>
                  <span className="text-[11px] text-[#86efac]">
                    {formatCompactUsd(c.totalProfitUsd)}
                  </span>
                </div>
                <div className="mt-0.5 text-[10px] text-[#a1adbf]">
                  Median Top-1: {formatRatioPct(c.medianTop1Share, 1)} | Top-5:{" "}
                  {formatRatioPct(c.medianTop5Share, 1)}
                </div>
              </div>
            );
          })}
        </div>

        {/* Interactive Concentration Bar Strip */}
        {concentrationSample.length > 0 && (
          <div className="mt-3 rounded border border-[#1d2636] bg-[#06080c] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[#a1adbf]">
              <span className="uppercase tracking-wider text-[#93c5fd]">
                Top-1 Profit Share Across Launches (click bar to open 30s Autopsy)
              </span>
              <span className="tabular-nums">
                Median Top-1: {formatRatioPct(overview.concentration.medianTop1Share, 1)} | Top-5:{" "}
                {formatRatioPct(overview.concentration.medianTop5Share, 1)} | A to Next Cohort:{" "}
                {formatRatioPct(overview.headline.cohortAToAnyNextRate, 1)}
              </span>
            </div>
            <div className="mt-2 flex h-9 items-end gap-1 overflow-x-auto pb-1">
              {concentrationSample.map((t) => {
                const isActive = selectedPool === t.pool && view === "autopsy";
                const heightPct = Math.max(16, Math.min(100, Math.round(t.top1Share * 100)));
                return (
                  <button
                    key={t.pool}
                    type="button"
                    onClick={() => switchView("autopsy", t.pool)}
                    title={`${t.symbol}: Top-1 profit ${formatRatioPct(t.top1Share, 1)} (${formatCompactUsd(t.totalProfit)})`}
                    aria-label={`Inspect ${t.symbol} 30s autopsy`}
                    className={`min-w-[8px] flex-1 rounded-t transition-colors ${
                      isActive
                        ? "bg-[#93c5fd]"
                        : t.top1Share >= 0.5
                        ? "bg-[#ef4444]/75 hover:bg-[#f97316]"
                        : "bg-[#f97316]/75 hover:bg-[#fb923c]"
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* Unified Lab Mode Tabs */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#1d2636] pt-3 font-mono text-xs">
          <button
            type="button"
            onClick={() => switchView("matrix")}
            className={`min-h-[34px] rounded border px-3.5 py-1.5 font-semibold transition-colors ${
              view === "matrix"
                ? "border-[#f97316] bg-[#f97316] text-[#06080c]"
                : "border-[#1d2636] bg-[#06080c] text-[#a1adbf] hover:border-[#2b374d] hover:text-[#f4f5f7]"
            }`}
          >
            Wallet Matrix ({overview.counts.cleanWallets.toLocaleString("en-US")})
          </button>
          <button
            type="button"
            onClick={() => switchView("analytics")}
            className={`min-h-[34px] rounded border px-3.5 py-1.5 font-semibold transition-colors ${
              view === "analytics"
                ? "border-[#f97316] bg-[#f97316] text-[#06080c]"
                : "border-[#1d2636] bg-[#06080c] text-[#a1adbf] hover:border-[#2b374d] hover:text-[#f4f5f7]"
            }`}
          >
            Cohort Analytics
          </button>
          <button
            type="button"
            onClick={() => switchView("autopsy")}
            className={`min-h-[34px] rounded border px-3.5 py-1.5 font-semibold transition-colors ${
              view === "autopsy"
                ? "border-[#f97316] bg-[#f97316] text-[#06080c]"
                : "border-[#1d2636] bg-[#06080c] text-[#a1adbf] hover:border-[#2b374d] hover:text-[#f4f5f7]"
            }`}
          >
            30s Pool Autopsies ({autopsyTokens.length})
          </button>
        </div>
      </motion.section>

      <AnimatePresence mode="wait">
      {view === "matrix" && (
        <motion.div
          key="lab-tab-matrix"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        >
          <StudyView initialData={matrixData} embedded />
        </motion.div>
      )}

      {view === "autopsy" && (
        <motion.div
          key="lab-tab-autopsy"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        >
          <AutopsyView
            initialTokens={autopsyTokens}
            initialDetail={autopsyDetail}
            initialGenerated={overview.generated}
            selectedPool={selectedPool}
            embedded
          />
        </motion.div>
      )}

      {view === "analytics" && (
        <motion.section
          key="lab-tab-analytics"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-4"
        >
          {/* Persistence Funnel + Bot Distortion + Concentration Distribution */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <MotionReveal delay={0.03} className="corvo-card-interactive rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4 lg:col-span-4 space-y-3 hover:border-[#f97316]/50">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
                Wallet Persistence Funnel
              </div>
              <div className="space-y-2 font-mono text-xs tabular-nums">
                {[
                  {
                    label: "Clean Tracked Wallets",
                    value: overview.counts.cleanWallets,
                    pct: 100,
                    color: "bg-[#93c5fd]",
                  },
                  {
                    label: "Winning Wallets (1+)",
                    value: overview.counts.winningWallets,
                    pct:
                      overview.counts.cleanWallets > 0
                        ? (overview.counts.winningWallets / overview.counts.cleanWallets) * 100
                        : 0,
                    color: "bg-[#22c55e]",
                  },
                  {
                    label: "Repeat Winners (2+)",
                    value: overview.analytics.walletDepth.repeatTwoPlus,
                    pct: overview.analytics.walletDepth.repeatSharePct,
                    color: "bg-[#f97316]",
                  },
                  {
                    label: "Multi-Cycle (3+ Wins)",
                    value: overview.analytics.walletDepth.repeatThreePlus,
                    pct:
                      overview.counts.winningWallets > 0
                        ? (overview.analytics.walletDepth.repeatThreePlus /
                            overview.counts.winningWallets) *
                          100
                        : 0,
                    color: "bg-[#ef4444]",
                  },
                ].map((step) => (
                  <div key={step.label} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#a1adbf]">{step.label}</span>
                      <span className="font-semibold text-[#f4f5f7]">
                        {step.value.toLocaleString("en-US")} ({step.pct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded bg-[#06080c]">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.max(2, Math.min(100, step.pct))}%` }}
                        transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                        className={`h-full rounded ${step.color}`}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-[#1d2636] pt-3 font-mono text-[11px] tabular-nums">
                <div className="rounded border border-[#1d2636] bg-[#06080c] p-2.5">
                  <div className="text-[10px] text-[#7c899e]">1-Hit Avg PnL</div>
                  <div className="mt-0.5 font-bold text-[#f4f5f7]">
                    {formatCompactUsd(overview.analytics.walletDepth.oneHitAvgPnlUsd)}
                  </div>
                </div>
                <div className="rounded border border-[#1d2636] bg-[#06080c] p-2.5">
                  <div className="text-[10px] text-[#7c899e]">Repeat Avg PnL</div>
                  <div className="mt-0.5 font-bold text-[#86efac]">
                    {formatCompactUsd(overview.analytics.walletDepth.repeatAvgPnlUsd)}
                  </div>
                </div>
              </div>
            </MotionReveal>

            <MotionReveal delay={0.07} className="corvo-card-interactive rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4 lg:col-span-4 space-y-3 hover:border-[#f59e0b]/50">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#f59e0b]">
                Infrastructure &amp; Bot Distortion
              </div>
              <p className="text-xs text-[#a1adbf]">
                Routing aggregators and bots inflate naive smart-money PnL tables unless filtered before cohort math.
              </p>
              <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                <div className="rounded border border-[#1d2636] bg-[#06080c] p-2.5">
                  <div className="text-[10px] text-[#7c899e]">Clean Trader Profit</div>
                  <div className="mt-0.5 text-sm font-bold text-[#86efac]">
                    {formatCompactUsd(overview.analytics.botDistortion.cleanProfitUsd)}
                  </div>
                </div>
                <div className="rounded border border-[#f59e0b]/40 bg-[#f59e0b]/10 p-2.5">
                  <div className="text-[10px] text-[#fcd34d]">Excluded Bot PnL</div>
                  <div className="mt-0.5 text-sm font-bold text-[#f59e0b]">
                    {formatCompactUsd(overview.analytics.botDistortion.flaggedProfitUsd)}
                  </div>
                </div>
              </div>
              <div className="space-y-1.5 border-t border-[#1d2636] pt-2.5 font-mono text-[11px] tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-[#a1adbf]">PnL Ceiling Trips</span>
                  <span className="font-bold text-[#f4f5f7]">
                    {overview.analytics.botDistortion.byReason.PNL_CEILING}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#a1adbf]">Balance Ceiling Trips</span>
                  <span className="font-bold text-[#f4f5f7]">
                    {overview.analytics.botDistortion.byReason.BALANCE_CEILING}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#a1adbf]">Trade-Count Ceiling Trips</span>
                  <span className="font-bold text-[#f4f5f7]">
                    {overview.analytics.botDistortion.byReason.TRADE_CEILING}
                  </span>
                </div>
              </div>
            </MotionReveal>

            <MotionReveal delay={0.11} className="corvo-card-interactive rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4 lg:col-span-4 space-y-3 hover:border-[#0052FF]/50">
              <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#93c5fd]">
                Top-1 Profit Share Distribution
              </div>
              <p className="text-xs text-[#a1adbf]">
                Share of clean launch profit captured by the single highest-earning wallet per token.
              </p>
              <div className="space-y-2 font-mono text-xs tabular-nums">
                {overview.analytics.concentrationBuckets.map((b) => {
                  const pct = (b.count / maxBucket) * 100;
                  return (
                    <div key={b.label} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#a1adbf]">{b.label}</span>
                        <span className="font-semibold text-[#f4f5f7]">{b.count} launches</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded bg-[#06080c]">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.max(3, pct)}%` }}
                          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                          className="h-full rounded bg-[#0052FF]"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </MotionReveal>
          </div>

          {/* Most Concentrated vs Healthiest Distributed Launches */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4">
              <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#ef4444]">
                Most Concentrated Launches (Top-1 Captured Profit)
              </h2>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#1d2636] text-left text-[10px] uppercase text-[#7c899e]">
                      <th className="py-2 pr-2">Token</th>
                      <th className="py-2 px-2 text-right">Top-1</th>
                      <th className="py-2 px-2 text-right">Top-5</th>
                      <th className="py-2 pl-2 text-right">Clean Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1d2636]">
                    {overview.analytics.topConcentratedTokens.map((t) => (
                      <tr key={t.token} className="hover:bg-[#111824]">
                        <td className="py-2 pr-2">
                          <button
                            type="button"
                            onClick={() => switchView("autopsy", t.pool)}
                            className="min-h-[28px] font-semibold text-[#93c5fd] hover:text-[#f97316] hover:underline"
                          >
                            {t.symbol}
                          </button>
                        </td>
                        <td className="py-2 px-2 text-right font-bold text-[#fca5a5]">
                          {formatRatioPct(t.top1Share, 1)}
                        </td>
                        <td className="py-2 px-2 text-right text-[#a1adbf]">
                          {formatRatioPct(t.top5Share, 1)}
                        </td>
                        <td className="py-2 pl-2 text-right text-[#86efac]">
                          {formatCompactUsd(t.totalProfit)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4">
              <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#22c55e]">
                Healthiest Profit Distribution (Lowest Top-1 Share)
              </h2>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#1d2636] text-left text-[10px] uppercase text-[#7c899e]">
                      <th className="py-2 pr-2">Token</th>
                      <th className="py-2 px-2 text-right">Top-1</th>
                      <th className="py-2 px-2 text-right">Top-5</th>
                      <th className="py-2 pl-2 text-right">Clean Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1d2636]">
                    {overview.analytics.healthiestTokens.map((t) => (
                      <tr key={t.token} className="hover:bg-[#111824]">
                        <td className="py-2 pr-2">
                          <button
                            type="button"
                            onClick={() => switchView("autopsy", t.pool)}
                            className="min-h-[28px] font-semibold text-[#93c5fd] hover:text-[#f97316] hover:underline"
                          >
                            {t.symbol}
                          </button>
                        </td>
                        <td className="py-2 px-2 text-right font-bold text-[#86efac]">
                          {formatRatioPct(t.top1Share, 1)}
                        </td>
                        <td className="py-2 px-2 text-right text-[#a1adbf]">
                          {formatRatioPct(t.top5Share, 1)}
                        </td>
                        <td className="py-2 pl-2 text-right text-[#f4f5f7]">
                          {formatCompactUsd(t.totalProfit)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </motion.section>
      )}
      </AnimatePresence>
    </div>
  );
}
