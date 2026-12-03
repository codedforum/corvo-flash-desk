"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { RefreshIcon, ExternalLinkIcon, ShieldLockIcon } from "./icons";
import { AttributionBanner, SourceRequestBadge } from "./source-badge";
import { CohortPipelineDiagram, Premium3DStage } from "./visuals";
import { TradeDeskShowcase } from "./trade-desk-showcase";
import { formatCompactUsd, formatDateTimeUtc, formatRatioPct } from "./format";
import { orbTokenUrl } from "@/lib/orb";
import { StudyOverviewData } from "@/lib/study-schemas";

const DESK_PILLARS = [
  {
    step: "GATE",
    title: "Pre-Trade Gate",
    detail: "Locks Solana buys until mint, freeze, concentration, age, and depth pass.",
    href: "/gate",
    accent: "text-[#fb923c] border-[#f97316]/40",
  },
  {
    step: "GRADE",
    title: "1s Fill Grader",
    detail: "Grades tx signatures in bps against same-second peers or prior 1s candle.",
    href: "/gate",
    accent: "text-[#93c5fd] border-[#0052FF]/50",
  },
  {
    step: "REPLAY",
    title: "30s Pool Autopsy",
    detail: "Replays liquidity peaks, first exits, and concentrated extraction cards.",
    href: "/autopsy",
    accent: "text-[#86efac] border-[#22c55e]/40",
  },
] as const;

export function OverviewView({ initialData }: { initialData: StudyOverviewData }) {
  const [data, setData] = useState<StudyOverviewData>(initialData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showZeroDataTokens, setShowZeroDataTokens] = useState(false);
  const [hoveredTokenIdx, setHoveredTokenIdx] = useState<number | null>(null);

  async function refreshOverview() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/study/overview", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as StudyOverviewData;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to refresh overview");
    } finally {
      setLoading(false);
    }
  }

  const repeatPct = data.headline.repeatWinnerRate * 100;
  const oneHitPct = data.headline.oneHitShare * 100;
  const hoveredToken =
    hoveredTokenIdx !== null ? data.tokensWithData[hoveredTokenIdx] ?? null : null;

  return (
    <div className="space-y-5">
      <AttributionBanner
        generated={data.generated}
        subtitle={`${data.callsRecorded} CoinGecko API calls, ${data.counts.tokensWithTraderData} cohorts`}
      />

      {/* Compact Premium Hero Stage */}
      <motion.section
        initial={{ opacity: 1, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="overflow-hidden rounded-lg border border-[#1d2636] bg-[#0b0f16]"
      >
        <div className="grid grid-cols-1 items-center gap-5 p-4 sm:p-6 lg:grid-cols-12">
          <div className="min-w-0 space-y-3.5 lg:col-span-7">
            <h1 className="text-2xl font-bold tracking-tight text-[#f4f5f7] sm:text-4xl">
              {data.headline.question}
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-[#a1adbf] sm:text-sm">
              {data.headline.verdict}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/gate"
                className="inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-md border border-[#f97316] bg-[#f97316] px-4 py-2 font-mono text-xs font-bold text-[#06080c] transition-transform hover:-translate-y-0.5 active:translate-y-0"
              >
                <ShieldLockIcon className="h-4 w-4" />
                <span>Open Pre-Trade Gate</span>
              </Link>
              <Link
                href="/study"
                className="inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center rounded-md border border-[#2b374d] bg-[#111824] px-4 py-2 font-mono text-xs font-semibold text-[#f4f5f7] transition-colors hover:border-[#0052FF] hover:text-[#93c5fd]"
              >
                Cohort Matrix
              </Link>
              <button
                type="button"
                onClick={refreshOverview}
                disabled={loading}
                aria-label="Reload study dataset"
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-[#1d2636] bg-[#06080c] px-3 py-2 font-mono text-xs text-[#a1adbf] transition-colors hover:border-[#f97316] hover:text-[#f4f5f7] disabled:opacity-50"
              >
                <RefreshIcon className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">{loading ? "Refreshing..." : "Reload"}</span>
              </button>
            </div>

            {/* Compact 3-Step Execution Workflow Strip */}
            <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
              {DESK_PILLARS.map((p) => (
                <Link
                  key={p.step}
                  href={p.href}
                  className={`group rounded-md border bg-[#06080c] p-2.5 transition-all hover:-translate-y-0.5 hover:bg-[#111824] ${p.accent}`}
                >
                  <div className="flex items-center justify-between font-mono text-[11px] font-bold">
                    <span>{p.title}</span>
                    <span className="opacity-70">{p.step}</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-[#a1adbf]">
                    {p.detail}
                  </p>
                </Link>
              ))}
            </div>
          </div>

          <div className="min-w-0 lg:col-span-5">
            <Premium3DStage
              src="/illustrations/hero-ledger.webp"
              alt="Solana cohort ledger hardware monolith"
              badge="LEDGER"
              caption="Obsidian Sol Execution Engine"
              accent="orange"
              priority
            />
          </div>
        </div>

        {error && (
          <p className="mx-4 mb-4 rounded border border-[#ef4444]/40 bg-[#ef4444]/10 px-3 py-2 font-mono text-xs text-[#fca5a5]">
            Refresh failed: {error}
          </p>
        )}

        {/* Compact KPI Strip: 2x2 on mobile, 4-col on desktop */}
        <div className="grid grid-cols-2 gap-2.5 border-t border-[#1d2636] bg-[#06080c]/60 p-3.5 sm:gap-3 sm:p-4 lg:grid-cols-4">
          <div className="rounded-md border border-[#1d2636] bg-[#0b0f16] p-3 sm:p-3.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#7c899e]">
              Repeat-Winner Rate
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2 font-mono tabular-nums">
              <span className="text-xl font-bold text-[#22c55e] sm:text-2xl">
                {repeatPct.toFixed(1)}%
              </span>
              <span className="text-[11px] text-[#a1adbf]">
                {data.counts.repeatWinners}/{data.counts.winningWallets}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-[#06080c]">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${Math.min(100, Math.max(2, repeatPct))}%` }}
                transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                className="h-full bg-[#22c55e]"
              />
            </div>
          </div>

          <div className="rounded-md border border-[#1d2636] bg-[#0b0f16] p-3 sm:p-3.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#7c899e]">
              One-Hit Share
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2 font-mono tabular-nums">
              <span className="text-xl font-bold text-[#f97316] sm:text-2xl">
                {oneHitPct.toFixed(1)}%
              </span>
              <span className="text-[11px] text-[#a1adbf]">
                {data.counts.oneHitWinners}/{data.counts.winningWallets}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-[#06080c]">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${Math.min(100, oneHitPct)}%` }}
                transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                className="h-full bg-[#f97316]"
              />
            </div>
          </div>

          <div className="rounded-md border border-[#1d2636] bg-[#0b0f16] p-3 sm:p-3.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#7c899e]">
              Median Concentration
            </div>
            <div className="mt-1 flex items-baseline gap-2.5 font-mono tabular-nums">
              <div>
                <span className="text-xl font-bold text-[#f4f5f7] sm:text-2xl">
                  {formatRatioPct(data.concentration.medianTop1Share, 0)}
                </span>
                <span className="ml-1 text-[10px] text-[#7c899e]">T1</span>
              </div>
              <div>
                <span className="text-base font-semibold text-[#93c5fd] sm:text-lg">
                  {formatRatioPct(data.concentration.medianTop5Share, 0)}
                </span>
                <span className="ml-1 text-[10px] text-[#7c899e]">T5</span>
              </div>
            </div>
            <div className="mt-1.5 font-mono text-[10px] text-[#a1adbf] tabular-nums">
              Mean T1 {formatRatioPct(data.concentration.meanTop1Share, 1)}
            </div>
          </div>

          <div className="rounded-md border border-[#1d2636] bg-[#0b0f16] p-3 sm:p-3.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#7c899e]">
              Cohorts &amp; Bot Filter
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 font-mono tabular-nums">
              <span className="text-xl font-bold text-[#f4f5f7] sm:text-2xl">
                {data.counts.tokensWithTraderData}
              </span>
              <span className="text-[11px] text-[#a1adbf]">
                / {data.counts.totalTokensPolled} pools
              </span>
            </div>
            <div className="mt-1.5 font-mono text-[10px] text-[#f59e0b] tabular-nums">
              {data.counts.flaggedBotRows} infra rows flagged
            </div>
          </div>
        </div>
      </motion.section>

      <TradeDeskShowcase />

      {/* Cohort A -> B -> C Persistence Test */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="min-w-0 space-y-3.5 rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4 sm:p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
                Chronological Cohort Persistence (A to B to C)
              </h2>
              <p className="mt-0.5 text-xs text-[#a1adbf]">
                Tests whether Cohort A winners reappear as winners in Cohort B or C.
              </p>
            </div>
            <Link href="/study" className="font-mono text-xs text-[#93c5fd] hover:underline">
              Inspect Matrix
            </Link>
          </div>

          <CohortPipelineDiagram
            cohortAWinners={data.headline.cohortAWinners}
            cohortBWinners={data.headline.cohortBWinners}
            cohortCWinners={data.headline.cohortCWinners}
            aToBCount={data.headline.cohortAToBCount}
            aToCCount={data.headline.cohortAToCCount}
            bToCCount={data.headline.cohortBToCCount}
            aToBRate={data.headline.cohortAToBRate}
            aToCRate={data.headline.cohortAToCRate}
            bToCRate={data.headline.cohortBToCRate}
          />

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {data.cohorts.map((c) => (
              <div
                key={c.cohort}
                className="rounded-md border border-[#1d2636] bg-[#06080c] p-3 transition-colors hover:border-[#2b374d]"
              >
                <div className="flex items-center justify-between">
                  <span className="rounded border border-[#0052FF]/50 bg-[#0052FF]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#93c5fd]">
                    Cohort {c.cohort}
                  </span>
                  <span className="font-mono text-[10px] text-[#7c899e] tabular-nums">
                    {c.tokenCount} tokens
                  </span>
                </div>
                <div className="mt-1.5 font-mono text-base font-bold text-[#f4f5f7] tabular-nums">
                  {c.winners} winners
                </div>
                <div className="mt-1 space-y-0.5 font-mono text-[11px] text-[#a1adbf] tabular-nums">
                  <div>Profit: {formatCompactUsd(c.totalProfitUsd)}</div>
                  <div>
                    Top1 {formatRatioPct(c.medianTop1Share, 0)} / Top5{" "}
                    {formatRatioPct(c.medianTop5Share, 0)}
                  </div>
                  <div className="text-[#f59e0b]">Flagged: {c.flaggedRows}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Method Note & Bot Filter Config */}
        <div className="min-w-0 rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4 sm:p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
              Method Note &amp; Bot Filter Rules
            </h2>
            <Link href="/methodology" className="font-mono text-xs text-[#93c5fd] hover:underline">
              Full Maths
            </Link>
          </div>
          <dl className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#a1adbf]">
            <div>
              <dt className="font-mono font-semibold text-[#f4f5f7]">1. Cohort Selection</dt>
              <dd className="mt-0.5">
                Solana pools ordered by{" "}
                <code className="font-mono text-[#f97316]">pool_created_at</code>.{" "}
                {data.counts.tokensWithTraderData} pools returned top-trader payloads;{" "}
                {data.counts.tokensWithoutTraderData} returned empty or 404 payloads.
              </dd>
            </div>
            <div>
              <dt className="font-mono font-semibold text-[#f4f5f7]">2. Winners &amp; Repeat Test</dt>
              <dd className="mt-0.5">
                Positive realized USD PnL only. Repeat winners win on 2 or more distinct tokens.
              </dd>
            </div>
            <div>
              <dt className="font-mono font-semibold text-[#f4f5f7]">
                3. Infrastructure / Bot Filter
              </dt>
              <dd className="mt-1">
                <ul className="space-y-1 rounded-md border border-[#1d2636] bg-[#06080c] p-2.5 font-mono text-[11px] tabular-nums">
                  <li className="flex items-center justify-between">
                    <span>Realized PnL ceiling</span>
                    <span className="text-[#f59e0b]">
                      &gt; {formatCompactUsd(data.thresholds.pnlCeilingUsd)}
                    </span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span>Token balance ceiling</span>
                    <span className="text-[#f59e0b]">
                      &gt; {data.thresholds.balanceCeiling.toLocaleString("en-US")}
                    </span>
                  </li>
                  <li className="flex items-center justify-between">
                    <span>Trade count ceiling</span>
                    <span className="text-[#f59e0b]">
                      &gt; {data.thresholds.tradeCeiling.toLocaleString("en-US")}
                    </span>
                  </li>
                </ul>
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Per-Token Profit Concentration Chart */}
      <section className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
              Per-Token Profit Concentration ({data.tokensWithData.length} Launches)
            </h2>
            <p className="mt-0.5 text-xs text-[#a1adbf]">
              Hover or tap a bar to inspect Top 1 / Top 5 share, or open it in Autopsy.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-[#fb923c]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#f97316]" /> Top 1
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#93c5fd]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#0052FF]" /> Top 2 to 5
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#a1adbf]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#334155]" /> Top 6 to 10
            </span>
          </div>
        </div>

        <div className="mt-2.5 flex min-h-[32px] flex-wrap items-center justify-between gap-2 rounded border border-[#1d2636] bg-[#06080c] px-3 py-1.5 font-mono text-xs tabular-nums">
          {hoveredToken ? (
            <>
              <div className="flex items-center gap-2">
                <span className="rounded border border-[#0052FF]/50 bg-[#0052FF]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#93c5fd]">
                  Cohort {hoveredToken.cohort}
                </span>
                <span className="font-bold text-[#f4f5f7]">{hoveredToken.symbol}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[#fb923c]">
                  Top 1: {(hoveredToken.top1Share * 100).toFixed(1)}%
                </span>
                <span className="text-[#93c5fd]">
                  Top 5: {(hoveredToken.top5Share * 100).toFixed(1)}%
                </span>
                <span className="text-[#22c55e]">
                  {formatCompactUsd(hoveredToken.totalProfit)}
                </span>
                <a
                  href={orbTokenUrl(hoveredToken.token)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded border border-[#2b374d] bg-[#111824] px-2 py-0.5 text-[10px] text-[#93c5fd] hover:border-[#0052FF]"
                >
                  <span>Orb Token</span>
                  <ExternalLinkIcon className="h-2.5 w-2.5" />
                </a>
              </div>
            </>
          ) : (
            <span className="text-[#7c899e]">
              Inspect any launch bar to view extraction share.
            </span>
          )}
        </div>

        <div className="mt-2.5 overflow-x-auto">
          <div className="flex min-w-[720px] items-end gap-1.5 rounded-md border border-[#1d2636] bg-[#06080c] p-3 pt-5">
            {data.tokensWithData.map((t, idx) => {
              const top1 = Math.max(0, Math.min(100, t.top1Share * 100));
              const top5Extra = Math.max(0, Math.min(100 - top1, (t.top5Share - t.top1Share) * 100));
              const rest = Math.max(0, 100 - top1 - top5Extra);

              return (
                <Link
                  key={t.token}
                  href={`/autopsy?pool=${encodeURIComponent(t.pool)}`}
                  onMouseEnter={() => setHoveredTokenIdx(idx)}
                  onFocus={() => setHoveredTokenIdx(idx)}
                  onMouseLeave={() => setHoveredTokenIdx(null)}
                  className="group flex flex-1 flex-col items-center gap-1"
                >
                  <div className="flex h-32 w-full max-w-[18px] flex-col-reverse overflow-hidden rounded-sm border border-[#1d2636] bg-[#0b0f16] transition-transform duration-150 group-hover:-translate-y-1 group-hover:border-[#f97316]">
                    <div style={{ height: `${top1}%` }} className="w-full bg-[#f97316]" />
                    <div style={{ height: `${top5Extra}%` }} className="w-full bg-[#0052FF]" />
                    <div style={{ height: `${rest}%` }} className="w-full bg-[#334155]" />
                  </div>
                  <span className="w-full truncate text-center font-mono text-[10px] text-[#7c899e] group-hover:text-[#f4f5f7]">
                    {t.symbol.slice(0, 5)}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>

        <SourceRequestBadge
          endpoint="/onchain/networks/solana/tokens/{token}/top_traders?sort=realized_pnl_usd_desc"
          label="Source requests"
        />
      </section>

      {/* Source Requests & Excluded Tokens Disclosure */}
      <section className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f4f5f7]">
            Source Request Ledger &amp; Zero-Trader Tokens
          </h2>
          <button
            type="button"
            onClick={() => setShowZeroDataTokens((v) => !v)}
            className="min-h-[38px] rounded border border-[#2b374d] bg-[#111824] px-3 py-1.5 font-mono text-[11px] text-[#a1adbf] transition-colors hover:border-[#f97316] hover:text-[#f4f5f7]"
          >
            {showZeroDataTokens
              ? "Hide zero-trader tokens"
              : `Inspect ${data.tokensWithoutData.length} zero-trader tokens`}
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {data.sourceRequests.map((req) => (
            <div
              key={req.label}
              className="rounded-md border border-[#1d2636] bg-[#06080c] p-3 font-mono text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#f4f5f7]">{req.label}</span>
                <span className="rounded border border-[#22c55e]/40 bg-[#22c55e]/10 px-1.5 py-0.5 text-[10px] text-[#86efac] tabular-nums">
                  {req.count} requests
                </span>
              </div>
              <div className="mt-1 truncate text-[11px] text-[#f97316]">{req.endpoint}</div>
              <p className="mt-1 font-sans text-xs text-[#7c899e]">{req.description}</p>
            </div>
          ))}
        </div>

        {showZeroDataTokens && (
          <div className="mt-3 overflow-x-auto rounded-md border border-[#1d2636] bg-[#06080c]">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-[#1d2636] text-[10px] uppercase text-[#7c899e]">
                <tr>
                  <th className="px-3 py-2">Symbol</th>
                  <th className="px-3 py-2">Token Mint</th>
                  <th className="px-3 py-2">Created</th>
                  <th className="px-3 py-2">HTTP Status</th>
                  <th className="px-3 py-2">Source Request</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1d2636]">
                {data.tokensWithoutData.map((t) => (
                  <tr key={t.token} className="hover:bg-[#0b0f16]">
                    <td className="px-3 py-2 font-semibold text-[#f4f5f7]">
                      <a
                        href={orbTokenUrl(t.token)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 hover:text-[#93c5fd] hover:underline"
                      >
                        <span>{t.symbol}</span>
                        <ExternalLinkIcon className="h-2.5 w-2.5" />
                      </a>
                    </td>
                    <td className="px-3 py-2 text-[#a1adbf]">
                      <a
                        href={orbTokenUrl(t.token)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-[#93c5fd] hover:underline"
                      >
                        {t.token}
                      </a>
                    </td>
                    <td className="px-3 py-2 text-[#7c899e]">{formatDateTimeUtc(t.created)}</td>
                    <td className="px-3 py-2 text-[#f59e0b]">{t.status}</td>
                    <td className="px-3 py-2">
                      {t.poolUrl ? (
                        <a
                          href={t.poolUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#93c5fd] hover:underline"
                        >
                          <span>{t.sourceEndpoint}</span>
                          <ExternalLinkIcon className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-[#7c899e]">{t.sourceEndpoint}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
