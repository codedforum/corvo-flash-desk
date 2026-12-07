"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { AttributionBanner } from "./source-badge";
import { MotionReveal, Premium3DStage } from "./visuals";
import { formatCompactNumber, formatCompactUsd } from "./format";

export interface MethodologyPayload {
  attribution: string;
  attributionUrl: string;
  gateRules: Array<{
    id: string;
    label: string;
    limit: string;
    sourceField: string;
    endpoint: string;
  }>;
  gradeBands: Array<{
    grade: string;
    threshold: string;
    meaning: string;
  }>;
  botFilter: {
    pnlCeilingUsd: number;
    balanceCeiling: number;
    tradeCeiling: number;
    flaggedRowsInStudy: number;
  };
  budget: {
    available: boolean;
    plan: string;
    rpmLimit: number;
    monthlyCredits: number;
    creditsUsed: number | null;
    creditsRemaining: number | null;
    utilizationPct: number | null;
    serverRpmCeiling: number;
    gateCacheTtlSec: number;
    gradeCacheTtlHours: number;
    checkedAt: string;
  };
  studyCounts: {
    totalTokensPolled: number;
    tokensWithTraderData: number;
    cleanWallets: number;
    winningWallets: number;
  };
}

export function MethodologyView({ data }: { data: MethodologyPayload }) {
  return (
    <div className="space-y-6">
      <AttributionBanner
        generated={data.budget.checkedAt}
        subtitle="Published Gate Rules, Grading Maths, Bot Filter & Analyst API Budget"
      />

      {/* Hero Stage */}
      <motion.section
        initial={{ opacity: 1, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="overflow-hidden rounded-lg border border-[#1d2636] bg-[#0b0f16]"
      >
        <div className="grid grid-cols-1 items-center gap-6 p-5 sm:p-6 lg:grid-cols-12">
          <div className="min-w-0 space-y-3 lg:col-span-7">
            <h1 className="text-2xl font-bold tracking-tight text-[#f4f5f7] sm:text-3xl">
              Methodology &amp; Stated Limits
            </h1>
            <p className="text-xs leading-relaxed text-[#a1adbf] sm:text-sm">
              Every rule and metric in Corvo Flash is computed from live CoinGecko Onchain API payloads using thresholds loaded from server environment variables. No scores are invented and no failed rules are hidden.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Link
                href="/trade?panel=gate"
                className="inline-flex min-h-[40px] items-center rounded-md border border-[#f97316] bg-[#f97316] px-4 py-2 font-mono text-xs font-bold text-[#06080c]"
              >
                Test Live Pre-Trade Gate
              </Link>
              <a
                href={data.attributionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center rounded-md border border-[#2b374d] bg-[#111824] px-4 py-2 font-mono text-xs text-[#93c5fd] hover:border-[#0052FF]"
              >
                {data.attribution}
              </a>
            </div>
          </div>

          <div className="lg:col-span-5">
            <Premium3DStage
              src="/illustrations/autopsy-optics.webp"
              alt="Optical bench slicing discrete candle intervals"
              badge="METHOD"
              caption="Deterministic CoinGecko Rules"
              accent="blue"
              priority
            />
          </div>
        </div>
      </motion.section>

      {/* Gate Rules & Execution Maths */}
      <MotionReveal delay={0.04} immediate className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="corvo-card-interactive rounded-lg border border-[#1d2636] bg-[#0b0f16] p-5 lg:col-span-7 hover:border-[#2b374d]">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
            1. Pre-Trade Gate Rules (Env Driven)
          </h2>
          <p className="mt-1 text-xs text-[#a1adbf]">
            A buy stays locked until every configured rule passes. Unknown upstream fields are flagged transparently rather than silently treated as healthy.
          </p>

          <div className="mt-4 overflow-x-auto rounded-md border border-[#1d2636] bg-[#06080c]">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-[#1d2636] text-[10px] uppercase text-[#7c899e]">
                <tr>
                  <th className="px-3 py-2.5">Rule</th>
                  <th className="px-3 py-2.5">Threshold</th>
                  <th className="px-3 py-2.5">CoinGecko Field</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1d2636]">
                {data.gateRules.map((r) => (
                  <tr key={r.id} className="hover:bg-[#0b0f16]">
                    <td className="px-3 py-2.5 font-sans font-medium text-[#f4f5f7]">
                      {r.label}
                    </td>
                    <td className="px-3 py-2.5 font-bold text-[#f97316]">{r.limit}</td>
                    <td className="px-3 py-2.5 text-[#a1adbf]">{r.sourceField}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="corvo-card-interactive space-y-4 rounded-lg border border-[#1d2636] bg-[#0b0f16] p-5 lg:col-span-5 hover:border-[#2b374d]">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
            2. Honest Reference Price Maths
          </h2>
          <div className="rounded-md border border-[#1d2636] bg-[#06080c] p-3.5 font-mono text-xs text-[#f4f5f7]">
            bps = ((paid_price / reference_price) - 1) * 10,000
          </div>
          <p className="text-xs leading-relaxed text-[#a1adbf]">
            We compare what you paid against the average price of other wallets&apos; trades in the exact same second. If none exist, we fall back to the close of the previous 1-second candle. We never grade against the candle your own fill created, because your fill moves that candle and would flatter the score.
          </p>
          <p className="text-xs leading-relaxed text-[#a1adbf]">
            The wallet audit on <Link href="/audit" className="text-[#93c5fd] hover:underline">/audit</Link> applies the same
            rule to any address: both legs of each swap are valued at the CoinGecko candle for the minute it landed in, and the
            difference is the cost. Selling out closes a token account and refunds about 0.002 SOL of rent, which is subtracted
            before the counter leg is valued, so a dust sale cannot read as a profit. Fills under $0.05 are shown and marked dust,
            never graded.
          </p>

          <div className="space-y-2">
            {data.gradeBands.map((b) => (
              <div
                key={b.grade}
                className="flex items-center justify-between gap-3 rounded border border-[#1d2636] bg-[#06080c] px-3 py-2 font-mono text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`rounded border px-2 py-0.5 font-bold ${
                      b.grade === "A"
                        ? "border-[#22c55e]/50 bg-[#22c55e]/15 text-[#86efac]"
                        : b.grade === "B"
                        ? "border-[#f97316]/50 bg-[#f97316]/15 text-[#fb923c]"
                        : b.grade === "C"
                        ? "border-[#f59e0b]/50 bg-[#f59e0b]/15 text-[#fcd34d]"
                        : "border-[#ef4444]/50 bg-[#ef4444]/15 text-[#fca5a5]"
                    }`}
                  >
                    Grade {b.grade}
                  </span>
                  <span className="font-semibold text-[#f4f5f7]">{b.threshold}</span>
                </div>
                <span className="font-sans text-[11px] text-[#a1adbf]">{b.meaning}</span>
              </div>
            ))}
          </div>
        </div>
      </MotionReveal>

      {/* Bot Filter + Live API Budget */}
      <MotionReveal delay={0.08} immediate className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="corvo-card-interactive rounded-lg border border-[#1d2636] bg-[#0b0f16] p-5 lg:col-span-6 hover:border-[#2b374d]">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#93c5fd]">
            3. Bot &amp; Infrastructure Filter (lib/botfilter.mjs)
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#a1adbf]">
            Fresh-token top traders often include routing aggregators (for example, one observed wallet held 300K tokens with ~$146M realized PnL). Flags are applied before computing cohort statistics and shown visibly per row, never silently dropped.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3 font-mono tabular-nums">
            <div className="rounded border border-[#1d2636] bg-[#06080c] p-3">
              <div className="text-[10px] uppercase text-[#7c899e]">Realized Ceiling</div>
              <div className="mt-1 text-base font-bold text-[#f59e0b]">
                {formatCompactUsd(data.botFilter.pnlCeilingUsd)}
              </div>
            </div>
            <div className="rounded border border-[#1d2636] bg-[#06080c] p-3">
              <div className="text-[10px] uppercase text-[#7c899e]">Balance Ceiling</div>
              <div className="mt-1 text-base font-bold text-[#f59e0b]">
                {formatCompactNumber(data.botFilter.balanceCeiling)}
              </div>
            </div>
            <div className="rounded border border-[#1d2636] bg-[#06080c] p-3">
              <div className="text-[10px] uppercase text-[#7c899e]">Trade Ceiling</div>
              <div className="mt-1 text-base font-bold text-[#f59e0b]">
                {data.botFilter.tradeCeiling.toLocaleString("en-US")}
              </div>
            </div>
          </div>
          <div className="mt-3 font-mono text-xs text-[#a1adbf] tabular-nums">
            Currently flagged in dataset: {data.botFilter.flaggedRowsInStudy} infrastructure rows across {data.studyCounts.tokensWithTraderData} cohorts.
          </div>
        </div>

        <div className="corvo-card-interactive rounded-lg border border-[#1d2636] bg-[#0b0f16] p-5 lg:col-span-6 hover:border-[#2b374d]">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#93c5fd]">
            4. Server API Key &amp; Cache Budget
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#a1adbf]">
            The CoinGecko Analyst key stays strictly server-side behind Zod-validated BFF routes, per-IP rate limiting, request coalescing, and explicit TTL caching.
          </p>

          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 font-mono tabular-nums">
            <div className="rounded border border-[#1d2636] bg-[#06080c] p-3">
              <div className="text-[10px] uppercase text-[#7c899e]">Plan Tier</div>
              <div className="mt-1 text-sm font-bold text-[#f4f5f7]">{data.budget.plan}</div>
            </div>
            <div className="rounded border border-[#1d2636] bg-[#06080c] p-3">
              <div className="text-[10px] uppercase text-[#7c899e]">RPM Ceiling</div>
              <div className="mt-1 text-sm font-bold text-[#f97316]">
                {data.budget.serverRpmCeiling} / {data.budget.rpmLimit}
              </div>
            </div>
            <div className="rounded border border-[#1d2636] bg-[#06080c] p-3">
              <div className="text-[10px] uppercase text-[#7c899e]">Gate Cache</div>
              <div className="mt-1 text-sm font-bold text-[#f4f5f7]">
                {data.budget.gateCacheTtlSec}s TTL
              </div>
            </div>
            <div className="rounded border border-[#1d2636] bg-[#06080c] p-3">
              <div className="text-[10px] uppercase text-[#7c899e]">Fill Candle Cache</div>
              <div className="mt-1 text-sm font-bold text-[#22c55e]">
                {data.budget.gradeCacheTtlHours}h TTL
              </div>
            </div>
          </div>

          <div className="mt-3 rounded border border-[#1d2636] bg-[#06080c] p-3 font-mono text-xs tabular-nums">
            {data.budget.available && data.budget.creditsRemaining !== null ? (
              <div className="flex items-center justify-between">
                <span className="text-[#a1adbf]">Monthly Credits Remaining</span>
                <span className="font-bold text-[#22c55e]">
                  {data.budget.creditsRemaining.toLocaleString("en-US")} /{" "}
                  {data.budget.monthlyCredits.toLocaleString("en-US")}
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#a1adbf]">Server Key Telemetry</span>
                <span className="font-bold text-[#22c55e]">
                  {data.budget.available ? "Active (credits redacted publicly)" : "Unavailable"}
                </span>
              </div>
            )}
          </div>
        </div>
      </MotionReveal>
    </div>
  );
}
