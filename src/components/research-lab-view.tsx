"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { AttributionBanner } from "./source-badge";
import { Premium3DStage } from "./visuals";
import { StudyView } from "./study-view";
import { AutopsyView } from "./autopsy-view";
import { formatCompactUsd, formatRatioPct } from "./format";
import {
  AutopsyDetailData,
  AutopsyTokenSummary,
  StudyMatrixData,
  StudyOverviewData,
} from "@/lib/study-schemas";

export type ResearchViewTab = "matrix" | "autopsy";

export function ResearchLabView({
  overview,
  matrixData,
  autopsyTokens,
  autopsyDetail,
  initialView,
  initialPool,
}: {
  overview: StudyOverviewData;
  matrixData: StudyMatrixData;
  autopsyTokens: AutopsyTokenSummary[];
  autopsyDetail: AutopsyDetailData | null;
  initialView: ResearchViewTab;
  initialPool?: string | null;
}) {
  const [view, setView] = useState<ResearchViewTab>(initialView);
  const [selectedPool, setSelectedPool] = useState<string | null>(
    initialPool ?? autopsyDetail?.token.pool ?? null
  );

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
      } else if (nextView === "matrix") {
        url.searchParams.delete("pool");
      }
      window.history.replaceState({}, "", url.pathname + url.search);
    }
  }

  const concentrationSample = overview.tokensWithData
    .filter((t) => t.top1Share > 0)
    .slice(0, 48);

  return (
    <div className="space-y-4">
      <AttributionBanner
        generated={overview.generated}
        subtitle={`488-launch research lab | ${overview.counts.cleanWallets.toLocaleString("en-US")} clean wallets across cohorts A, B, C`}
      />

      <motion.section
        initial={{ opacity: 1, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="overflow-hidden rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4 sm:p-5"
      >
        <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
          <div className="min-w-0 space-y-2 lg:col-span-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#f97316]/35 bg-[#f97316]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#fb923c]">
              Empirical Baseline | {overview.counts.totalTokensPolled} Polled Launches
            </div>
            <h1 className="text-xl font-bold tracking-tight text-[#f4f5f7] sm:text-2xl">
              488-Launch Lab: Cohort Persistence &amp; 30s Pool Autopsies
            </h1>
            <p className="text-xs leading-relaxed text-[#a1adbf] sm:text-sm">
              Across {overview.counts.tokensWithTraderData} launches with CoinGecko trader ledgers,{" "}
              <span className="font-semibold text-[#f4f5f7]">
                {formatRatioPct(overview.headline.oneHitShare, 1)} of winning wallets scored on 1 token only
              </span>
              . Explore every wallet row in the Cohort Matrix or step through 30-second pool drawdowns.
            </p>
          </div>
          <div className="min-w-0 lg:col-span-4">
            <Premium3DStage
              src={
                view === "autopsy"
                  ? "/illustrations/autopsy-optics.webp"
                  : "/illustrations/study-matrix-3d.webp"
              }
              alt="488-launch Solana cohort persistence and drawdown optics"
              badge={view === "autopsy" ? "OPTICS" : "MATRIX"}
              caption={view === "autopsy" ? "30s Launch Replay" : "Cross-Cohort Persistence"}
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
                className="rounded border border-[#1d2636] bg-[#06080c] px-3 py-2.5"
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

      {view === "matrix" ? (
        <StudyView initialData={matrixData} embedded />
      ) : (
        <AutopsyView
          initialTokens={autopsyTokens}
          initialDetail={autopsyDetail}
          initialGenerated={overview.generated}
          selectedPool={selectedPool}
          embedded
        />
      )}
    </div>
  );
}
