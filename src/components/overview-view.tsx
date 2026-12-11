"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { RefreshIcon, ShieldLockIcon } from "./icons";
import { AttributionBanner } from "./source-badge";
import { Premium3DStage, MotionReveal } from "./visuals";
import { TradeDeskShowcase } from "./trade-desk-showcase";
import { formatRatioPct } from "./format";
import { StudyOverviewData } from "@/lib/study-schemas";
import { ProofFillsStrip } from "./proof-fills";
import type { ProofFill } from "@/lib/proof-fills";

const DESK_PILLARS = [
  {
    step: "GATE",
    title: "Pre-Trade Gate",
    detail: "Locks Solana buys until mint, freeze, concentration, age, and depth pass.",
    href: "/trade?panel=gate",
    accent: "text-[#fb923c] border-[#f97316]/40",
  },
  {
    step: "GRADE",
    title: "1s Fill Grader",
    detail: "Grades tx signatures in bps against same-second peers or prior 1s candle.",
    href: "/audit?tab=fill",
    accent: "text-[#93c5fd] border-[#0052FF]/50",
  },
  {
    step: "REPLAY",
    title: "30s Pool Autopsy",
    detail: "Replays liquidity peaks, first exits, and concentrated extraction across tracked launches.",
    href: "/study?view=autopsy",
    accent: "text-[#86efac] border-[#22c55e]/40",
  },
] as const;

export function OverviewView({
  initialData,
  proofFills = [],
  proofTotal = 0,
}: {
  initialData: StudyOverviewData;
  proofFills?: ProofFill[];
  proofTotal?: number;
}) {
  const [data, setData] = useState<StudyOverviewData>(initialData);
  const [fillsState, setFillsState] = useState<ProofFill[]>(proofFills);
  const [fillsTotalState, setFillsTotalState] = useState<number>(proofTotal);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refreshOverview(silent = false) {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const [ovRes, fillsRes] = await Promise.all([
        fetch("/api/study/overview", { cache: "no-store" }),
        fetch("/api/fills?limit=6&shape=proof", { cache: "no-store" }),
      ]);
      if (!ovRes.ok) throw new Error(`HTTP ${ovRes.status}`);
      const json = (await ovRes.json()) as StudyOverviewData;
      setData(json);
      if (fillsRes.ok) {
        const fillsJson = (await fillsRes.json()) as { fills?: ProofFill[]; total?: number };
        if (Array.isArray(fillsJson.fills)) {
          setFillsState(fillsJson.fills);
          setFillsTotalState(Number(fillsJson.total ?? fillsJson.fills.length));
        }
      }
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : "Failed to refresh overview");
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void refreshOverview(true);
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  const repeatPct = data.headline.repeatWinnerRate * 100;
  const oneHitPct = data.headline.oneHitShare * 100;

  return (
    <div className="space-y-5">
      <AttributionBanner
        generated={data.generated}
        subtitle={`Auto-synced live | ${data.counts.tokensWithTraderData} ledgered launches | ${data.counts.cleanWallets} clean wallets`}
      />

      <ProofFillsStrip fills={fillsState} total={fillsTotalState} />

      <MotionReveal delay={0.05} immediate>
        <TradeDeskShowcase />
      </MotionReveal>

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="overflow-hidden rounded-lg border border-[#1d2636] bg-[#0b0f16]"
      >
        <div className="grid grid-cols-1 items-center gap-5 p-4 sm:p-6 lg:grid-cols-12">
          <div className="min-w-0 space-y-3.5 lg:col-span-7">
            <h2 className="text-2xl font-bold tracking-tight text-[#f4f5f7] sm:text-4xl">
              {data.headline.question}
            </h2>
            <p className="max-w-2xl text-xs leading-relaxed text-[#a1adbf] sm:text-sm">
              {data.headline.verdict}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/trade?panel=gate"
                className="inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-md border border-[#f97316] bg-[#f97316] px-4 py-2 font-mono text-xs font-bold text-[#06080c] transition-transform hover:-translate-y-0.5 active:translate-y-0"
              >
                <ShieldLockIcon className="h-4 w-4" />
                <span>Open Trade &amp; Gate</span>
              </Link>
              <Link
                href="/study"
                className="inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center rounded-md border border-[#2b374d] bg-[#111824] px-4 py-2 font-mono text-xs font-semibold text-[#f4f5f7] transition-colors hover:border-[#0052FF] hover:text-[#93c5fd]"
              >
                Solana Launch Lab ({data.counts.tokensWithTraderData})
              </Link>
              <button
                type="button"
                onClick={() => refreshOverview(false)}
                disabled={loading}
                aria-label="Reload study dataset"
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-[#1d2636] bg-[#06080c] px-3 py-2 font-mono text-xs text-[#a1adbf] transition-colors hover:border-[#f97316] hover:text-[#f4f5f7] disabled:opacity-50"
              >
                <RefreshIcon className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">{loading ? "Refreshing..." : "Reload"}</span>
              </button>
            </div>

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
                  <p className="mt-1 text-[11px] leading-snug text-[#a1adbf]">{p.detail}</p>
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

        <div className="grid grid-cols-2 gap-2.5 border-t border-[#1d2636] bg-[#06080c]/60 p-3.5 sm:gap-3 sm:p-4 lg:grid-cols-4">
          <div className="corvo-card-interactive rounded-md border border-[#1d2636] bg-[#0b0f16] p-3 sm:p-3.5">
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

          <div className="corvo-card-interactive rounded-md border border-[#1d2636] bg-[#0b0f16] p-3 sm:p-3.5">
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

          <div className="corvo-card-interactive rounded-md border border-[#1d2636] bg-[#0b0f16] p-3 sm:p-3.5">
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

          <div className="corvo-card-interactive rounded-md border border-[#1d2636] bg-[#0b0f16] p-3 sm:p-3.5">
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

    </div>
  );
}
