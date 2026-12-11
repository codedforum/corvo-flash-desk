"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  CloseIcon,
  CopyIcon,
  ExternalLinkIcon,
  SearchIcon,
} from "./icons";
import { AttributionBanner } from "./source-badge";
import { MotionReveal, Premium3DStage } from "./visuals";
import {
  formatAuditUsd,
  formatDateTimeUtc,
  formatShortDateTimeUtc,
  shortAddress,
} from "./format";
import type { AuditFill, WalletAuditResult } from "@/lib/audit-types";
import type { WalletRankData } from "@/lib/study-schemas";
import { FillGraderPanel } from "./fill-grader-panel";
import { WalletRankView } from "./wallet-rank-view";

const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const DESK_SAMPLE_WALLET = "6FE294omNqwoL6Bb9KGSdMisaBYGYoKESSY9JjK5L7w6";
const LIMIT_OPTIONS = [6, 12, 18, 25] as const;

const GRADE_STYLE: Record<string, string> = {
  A: "border-[#22c55e]/60 bg-[#22c55e]/15 text-[#86efac]",
  B: "border-[#f97316]/60 bg-[#f97316]/15 text-[#fb923c]",
  C: "border-[#f59e0b]/60 bg-[#f59e0b]/15 text-[#fcd34d]",
  D: "border-[#ef4444]/50 bg-[#ef4444]/10 text-[#fca5a5]",
};

const SIDE_LABEL: Record<AuditFill["side"], string> = {
  buy: "BUY",
  sell: "SELL",
  swap: "SWAP",
};

function bpsText(bps: number | null) {
  if (bps === null || !Number.isFinite(bps)) return "n/a";
  const rounded = Math.round(bps);
  return `${rounded > 0 ? "+" : ""}${rounded} bps`;
}

function bpsTone(bps: number | null) {
  if (bps === null || !Number.isFinite(bps)) return "text-[#7c899e]";
  if (bps <= 25) return "text-[#86efac]";
  if (bps <= 75) return "text-[#fb923c]";
  if (bps <= 150) return "text-[#fcd34d]";
  return "text-[#fca5a5]";
}

function pctText(v: number | null) {
  if (v === null || !Number.isFinite(v)) return "n/a";
  return `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
}

function pctTone(v: number | null) {
  if (v === null || !Number.isFinite(v)) return "text-[#59657a]";
  if (v > 0.05) return "text-[#86efac]";
  if (v < -0.05) return "text-[#fca5a5]";
  return "text-[#7c899e]";
}

function Stat({
  label,
  value,
  hint,
  tone = "text-[#f4f5f7]",
}: {
  label: string;
  value: string;
  hint: string;
  tone?: string;
}) {
  return (
    <div className="corvo-card-interactive rounded-xl border border-[#1d2636] bg-[#0b0f16] p-4 hover:border-[#2b374d]">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7c899e]">{label}</p>
      <p className={`mt-2 font-mono text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
      <p className="mt-1 font-mono text-[11px] leading-relaxed text-[#7c899e]">{hint}</p>
    </div>
  );
}

function AuditSkeleton() {
  return (
    <div className="mt-6 space-y-5" aria-busy="true" aria-label="Running wallet fill audit">
      <div className="flex items-center gap-2 font-mono text-xs text-[#a1adbf]">
        <span className="h-2 w-2 animate-pulse rounded-full bg-[#f97316]" />
        <span>Reading confirmed transactions from Solana RPC and pricing each fill with CoinGecko candles...</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-xl border border-[#1d2636] bg-[#0b0f16]"
          />
        ))}
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[1.65fr_1fr]">
        <div className="h-72 animate-pulse rounded-xl border border-[#1d2636] bg-[#0b0f16]" />
        <div className="space-y-4">
          <div className="h-32 animate-pulse rounded-xl border border-[#1d2636] bg-[#0b0f16]" />
          <div className="h-28 animate-pulse rounded-xl border border-[#1d2636] bg-[#0b0f16]" />
        </div>
      </div>
    </div>
  );
}

export type AuditTab = "wallet" | "fill" | "rank";

export function AuditView({
  initialTab = "wallet",
  initialWallet = "",
  initialLimit = 6,
  initialPool = "",
  initialSig = "",
  initialPaid = "",
  initialRankData,
}: {
  initialTab?: AuditTab;
  initialWallet?: string;
  initialLimit?: number;
  initialPool?: string;
  initialSig?: string;
  initialPaid?: string;
  initialRankData?: WalletRankData;
}) {
  const safeInitialLimit = LIMIT_OPTIONS.includes(initialLimit as (typeof LIMIT_OPTIONS)[number])
    ? initialLimit
    : 6;

  const [tab, setTab] = useState<AuditTab>(initialTab);
  const [wallet, setWallet] = useState(initialWallet);
  const [limit, setLimit] = useState<number>(safeInitialLimit);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<WalletAuditResult | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const syncUrl = useCallback((address: string, max: number, activeTab: AuditTab = "wallet") => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (activeTab === "wallet") url.searchParams.delete("tab");
    else url.searchParams.set("tab", activeTab);
    if (address) url.searchParams.set("wallet", address);
    if (max === 6) url.searchParams.delete("limit");
    else url.searchParams.set("limit", String(max));
    window.history.replaceState(null, "", url.pathname + url.search);
  }, []);

  const run = useCallback(
    async (address: string, max = limit) => {
      const trimmed = address.trim();
      if (!trimmed) {
        setError("Paste a Solana wallet address to audit its recent swaps.");
        return;
      }
      if (!SOLANA_ADDRESS_RE.test(trimmed)) {
        setError("Enter a valid Solana wallet address (32 to 44 base58 characters).");
        return;
      }

      setLoading(true);
      setError(null);
      setWallet(trimmed);

      try {
        const res = await fetch(
          `/api/audit?wallet=${encodeURIComponent(trimmed)}&limit=${max}`,
          { cache: "no-store" }
        );
        const json = await res.json();
        if (!res.ok) {
          setData(null);
          const issueMsg = Array.isArray(json?.issues) ? json.issues[0]?.message : null;
          setError(
            issueMsg ||
              json?.message ||
              json?.error ||
              "The audit could not run. Check the wallet address."
          );
          return;
        }
        setData(json as WalletAuditResult);
        syncUrl(trimmed, max);
      } catch {
        setError("The audit request failed. Try again in a moment.");
      } finally {
        setLoading(false);
      }
    },
    [limit, syncUrl]
  );

  useEffect(() => {
    if (initialWallet) void run(initialWallet, safeInitialLimit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(wallet, limit);
  }

  function handleLimitChange(nextLimit: number) {
    setLimit(nextLimit);
    const activeWallet = wallet.trim() || data?.wallet || "";
    if (activeWallet && SOLANA_ADDRESS_RE.test(activeWallet) && data) {
      void run(activeWallet, nextLimit);
    }
  }

  async function copyShareLink() {
    if (typeof window === "undefined" || !data) return;
    const url = new URL(window.location.href);
    url.searchParams.set("wallet", data.wallet);
    if (limit === 12) url.searchParams.delete("limit");
    else url.searchParams.set("limit", String(limit));
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  const summary = data?.summary;
  const totalTone =
    summary && summary.bps !== null && Number.isFinite(summary.bps)
      ? summary.bps > 75
        ? "text-[#fca5a5]"
        : summary.bps > 25
          ? "text-[#fcd34d]"
          : "text-[#86efac]"
      : "text-[#f4f5f7]";

  const pricedBuckets = summary ? summary.byBucket.filter((b) => b.count > 0) : [];

  return (
    <div className="mx-auto w-full max-w-[1440px] py-2 sm:py-4">
      <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
        <div className="min-w-0 space-y-3 lg:col-span-8">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#f97316]">
              After the trade
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#f4f5f7] sm:text-3xl">
              Audit, 1s Fill Grader &amp; Cohort Rank
            </h1>
            <p className="mt-2 max-w-[68ch] text-sm text-[#a1adbf]">
              Audit any Solana wallet against CoinGecko minute candles, grade a single signature against its 1-second candle, or rank a wallet against{" "}
              {initialRankData
                ? `${initialRankData.cohortStats.totalWinningWallets.toLocaleString("en-US")} live cohort winners`
                : "live cohort winners"}.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Audit modes"
            className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#1d2636] bg-[#0b0f16] p-1 font-mono text-xs"
          >
            {(
              [
                { id: "wallet", label: "Wallet Fill Audit" },
                { id: "fill", label: "1s Fill Grader" },
                { id: "rank", label: "Cohort Rank" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => {
                  setTab(item.id);
                  syncUrl(wallet.trim(), limit, item.id);
                }}
                className={`min-h-[36px] rounded-md px-3 py-1.5 font-semibold transition-colors ${
                  tab === item.id
                    ? "bg-[#f97316] text-[#06080c]"
                    : "text-[#a1adbf] hover:text-[#f4f5f7]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-w-0 lg:col-span-4">
          <Premium3DStage
            src={tab === "fill" ? "/illustrations/gate-vault.webp" : "/illustrations/wallet-rank-3d.webp"}
            alt="Cryptographic fill audit and percentile verification hardware"
            badge={tab === "fill" ? "1S GRADER" : tab === "rank" ? "RANK" : "AUDIT"}
            caption={tab === "fill" ? "Sub-Second Candle Proof" : tab === "rank" ? "Cohort Percentile Engine" : "Multi-Fill Swap Audit"}
            accent={tab === "fill" ? "orange" : "blue"}
            compact
            priority
          />
        </div>
      </div>

      <AnimatePresence mode="wait">
      {tab === "fill" ? (
        <motion.div
          key="audit-tab-fill"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="mt-5"
        >
          <FillGraderPanel
            initialPool={initialPool}
            initialSig={initialSig}
            initialPaid={initialPaid}
          />
        </motion.div>
      ) : tab === "rank" && initialRankData ? (
        <motion.div
          key="audit-tab-rank"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="mt-5"
        >
          <WalletRankView
            initialData={initialRankData}
            initialAddress={
              SOLANA_ADDRESS_RE.test((wallet || initialWallet).trim())
                ? (wallet || initialWallet).trim()
                : ""
            }
            embedded
          />
        </motion.div>
      ) : (
        <motion.div
          key="audit-tab-wallet"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        >
      <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-stretch">
        <label className="relative flex-1">
          <span className="sr-only">Solana wallet address</span>
          <input
            value={wallet}
            onChange={(e) => {
              setWallet(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Paste Solana wallet address (base58)..."
            aria-label="Solana wallet address"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={error ? "true" : undefined}
            className="h-11 w-full rounded-lg border border-[#1d2636] bg-[#0b0f16] pl-3 pr-11 font-mono text-sm text-[#f4f5f7] outline-none transition-colors placeholder:text-[#59657a] focus:border-[#f97316]/70"
          />
          {wallet ? (
            <button
              type="button"
              onClick={() => {
                setWallet("");
                setError(null);
              }}
              aria-label="Clear wallet address"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-[#7c899e] transition-colors hover:bg-[#111824] hover:text-[#f4f5f7]"
            >
              <CloseIcon className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </label>

        <div className="flex flex-wrap items-center gap-2 sm:contents">
          <div
            role="group"
            aria-label="Maximum fills to inspect"
            className="flex h-11 items-center gap-1 rounded-lg border border-[#1d2636] bg-[#0b0f16] px-2.5"
          >
            <span className="mr-1 font-mono text-[11px] uppercase tracking-[0.12em] text-[#7c899e]">
              Fills
            </span>
            {LIMIT_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => handleLimitChange(n)}
                aria-pressed={limit === n}
                className={`inline-flex h-8 min-w-[32px] cursor-pointer items-center justify-center rounded px-2 font-mono text-xs tabular-nums transition-colors ${
                  limit === n
                    ? "bg-[#1d2636] font-semibold text-[#f97316]"
                    : "text-[#7c899e] hover:bg-[#111824] hover:text-[#f4f5f7]"
                }`}
              >
                {n}
              </button>
            ))}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#f97316] px-5 font-mono text-sm font-semibold text-[#0b0f16] transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-initial"
          >
            <SearchIcon className="h-4 w-4 shrink-0" />
            <span>{loading ? "Auditing..." : "Audit wallet"}</span>
          </button>
        </div>
      </form>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-[#7c899e]">
        <span>No wallet handy?</span>
        <button
          type="button"
          onClick={() => {
            setWallet(DESK_SAMPLE_WALLET);
            void run(DESK_SAMPLE_WALLET, limit);
          }}
          className="cursor-pointer rounded border border-[#1d2636] bg-[#0b0f16] px-2 py-1 text-[#fb923c] transition-colors hover:border-[#f97316]/60 hover:text-[#f97316]"
        >
          Audit the desk wallet
        </button>
        <span>(a live mainnet wallet with recent graded fills).</span>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-[#ef4444]/40 bg-[#ef4444]/10 px-3.5 py-2.5 font-mono text-xs text-[#fca5a5]"
        >
          {error}
        </p>
      ) : null}

      {loading && !data ? <AuditSkeleton /> : null}

      {summary && data ? (
        <div className={`mt-6 space-y-5 transition-opacity ${loading ? "opacity-65" : "opacity-100"}`}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label="Given up vs market"
              value={formatAuditUsd(summary.costUsd)}
              hint={`${bpsText(summary.bps)} across ${summary.pricedFills} priced ${summary.pricedFills === 1 ? "fill" : "fills"}`}
              tone={totalTone}
            />
            <Stat
              label="Median fill"
              value={bpsText(summary.medianBps)}
              hint={
                summary.grades.A + summary.grades.B + summary.grades.C + summary.grades.D > 0
                  ? `${summary.grades.A} A, ${summary.grades.B} B, ${summary.grades.C} C, ${summary.grades.D} D`
                  : "No letter grades yet"
              }
              tone={bpsTone(summary.medianBps)}
            />
            <Stat
              label="Network and priority fees"
              value={formatAuditUsd(summary.feesUsd)}
              hint={
                summary.feeSharePct === null
                  ? "Not priced"
                  : `${summary.feeSharePct.toFixed(2)}% of spend, ${formatAuditUsd(summary.priorityUsd)} of it priority`
              }
            />
            <Stat
              label="Fills found"
              value={`${summary.pricedFills}/${summary.fills}`}
              hint={
                data.window.from
                  ? `${formatShortDateTimeUtc(data.window.from)} to ${formatShortDateTimeUtc(data.window.to)} UTC`
                  : "No swaps in this window"
              }
            />
          </div>

          <div className="grid items-start gap-4 xl:grid-cols-[1.65fr_1fr]">
            <div className="overflow-hidden rounded-xl border border-[#1d2636] bg-[#0b0f16]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1d2636] px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7c899e]">
                    Fills, newest first
                  </h2>
                  <span className="rounded border border-[#1d2636] bg-[#06080c] px-1.5 py-0.5 font-mono text-[10px] text-[#7c899e] tabular-nums">
                    {data.fills.length}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-[#7c899e]">
                    {shortAddress(data.wallet, 6, 6)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyShareLink()}
                    className="inline-flex cursor-pointer items-center gap-1 rounded border border-[#1d2636] bg-[#06080c] px-2 py-0.5 font-mono text-[10px] text-[#a1adbf] transition-colors hover:border-[#f97316]/60 hover:text-[#f97316]"
                    title="Copy direct link to this wallet audit"
                  >
                    <CopyIcon className="h-3 w-3 shrink-0" />
                    <span>{copiedLink ? "Copied" : "Share"}</span>
                  </button>
                </div>
              </div>

              {data.fills.length === 0 ? (
                <div className="px-4 py-10 text-center font-mono text-xs text-[#7c899e]">
                  No two-leg swaps were found in the last {data.window.signatures} confirmed transactions.
                </div>
              ) : (
                <>
                  {/* Desktop / Tablet table */}
                  <div className="hidden max-h-[540px] overflow-auto sm:block">
                    <table className="w-full border-collapse text-left font-mono text-xs">
                      <thead className="sticky top-0 z-10 bg-[#0b0f16] text-[11px] text-[#7c899e]">
                        <tr className="border-b border-[#1d2636]">
                          <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">When (UTC)</th>
                          <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">Side</th>
                          <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">Token</th>
                          <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium">Size</th>
                          <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium">Cost</th>
                          <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium">bps</th>
                          <th className="whitespace-nowrap px-2.5 py-2.5 text-center font-medium">Grade</th>
                          <th className="px-2.5 py-2.5 font-medium">Route</th>
                          <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium">5m</th>
                          <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium">24h</th>
                          <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium">Tx</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.fills.map((f) => (
                          <tr
                            key={f.sig}
                            className="border-t border-[#141c28] align-middle transition-colors hover:bg-[#111824]/45"
                          >
                            <td
                              className="whitespace-nowrap px-2.5 py-2.5 tabular-nums text-[#a1adbf]"
                              title={formatDateTimeUtc(f.ts)}
                            >
                              {formatShortDateTimeUtc(f.ts)}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2.5 text-[#a1adbf]">
                              <span>{SIDE_LABEL[f.side]}</span>
                              {f.dust ? (
                                <span className="ml-1.5 rounded border border-[#2b374d] bg-[#111824] px-1 py-0.5 text-[10px] text-[#7c899e]">
                                  DUST
                                </span>
                              ) : null}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2.5 font-semibold text-[#f4f5f7]">
                              <Link
                                href={`/trade?panel=gate&token=${encodeURIComponent(f.mint)}`}
                                className="transition-colors hover:text-[#f97316]"
                                title={`Run Pre-Trade Gate on ${f.symbol}`}
                              >
                                {f.symbol}
                              </Link>
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-[#a1adbf]">
                              {f.paidUsd === null ? "n/a" : formatAuditUsd(f.paidUsd)}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums text-[#a1adbf]">
                              {f.costUsd === null ? "n/a" : formatAuditUsd(f.costUsd)}
                            </td>
                            <td
                              className={`whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums font-semibold ${bpsTone(f.bps)}`}
                            >
                              {bpsText(f.bps)}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2.5 text-center">
                              {f.grade ? (
                                <span
                                  className={`inline-flex min-w-6 justify-center rounded border px-1.5 py-0.5 ${GRADE_STYLE[f.grade]}`}
                                >
                                  {f.grade}
                                </span>
                              ) : (
                                <span className="text-[#59657a]">n/a</span>
                              )}
                            </td>
                            <td className="px-2.5 py-2.5 text-[#a1adbf]">{f.route}</td>
                            <td className={`whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums ${pctTone(f.drift5mPct)}`}>
                              {pctText(f.drift5mPct)}
                            </td>
                            <td className={`whitespace-nowrap px-2.5 py-2.5 text-right tabular-nums ${pctTone(f.drift24hPct)}`}>
                              {pctText(f.drift24hPct)}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                              <a
                                href={f.txUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex rounded p-1 text-[#7c899e] transition-colors hover:bg-[#111824] hover:text-[#f97316]"
                                aria-label={`View transaction ${f.sig}`}
                                title="View transaction on Orb"
                              >
                                <ExternalLinkIcon className="h-3.5 w-3.5 shrink-0" />
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile card list */}
                  <div className="divide-y divide-[#141c28] sm:hidden">
                    {data.fills.map((f) => (
                      <div key={f.sig} className="space-y-2.5 px-3.5 py-3 font-mono text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/trade?panel=gate&token=${encodeURIComponent(f.mint)}`}
                              className="text-sm font-bold text-[#f4f5f7] hover:text-[#f97316]"
                            >
                              {f.symbol}
                            </Link>
                            <span className="rounded border border-[#1d2636] bg-[#06080c] px-1.5 py-0.5 text-[10px] text-[#a1adbf]">
                              {SIDE_LABEL[f.side]}
                            </span>
                            {f.dust ? (
                              <span className="rounded border border-[#2b374d] bg-[#111824] px-1.5 py-0.5 text-[10px] text-[#7c899e]">
                                DUST
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className={`font-semibold tabular-nums ${bpsTone(f.bps)}`}>
                              {bpsText(f.bps)}
                            </span>
                            {f.grade ? (
                              <span
                                className={`inline-flex min-w-6 justify-center rounded border px-1.5 py-0.5 ${GRADE_STYLE[f.grade]}`}
                              >
                                {f.grade}
                              </span>
                            ) : (
                              <span className="text-[#59657a]">n/a</span>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#141c28] bg-[#06080c] px-2.5 py-2 text-[11px]">
                          <div>
                            <div className="text-[#59657a]">Size</div>
                            <div className="mt-0.5 tabular-nums text-[#d3dae5]">
                              {f.paidUsd === null ? "n/a" : formatAuditUsd(f.paidUsd)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#59657a]">Cost</div>
                            <div className="mt-0.5 tabular-nums text-[#d3dae5]">
                              {f.costUsd === null ? "n/a" : formatAuditUsd(f.costUsd)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#59657a]">5m / 24h</div>
                            <div className="mt-0.5 tabular-nums text-[#a1adbf]">
                              {pctText(f.drift5mPct)} / {pctText(f.drift24hPct)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#7c899e]">
                          <span className="truncate">{f.route}</span>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="tabular-nums">{formatShortDateTimeUtc(f.ts)}</span>
                            <a
                              href={f.txUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded border border-[#1d2636] bg-[#06080c] px-2 py-0.5 text-[#a1adbf] hover:border-[#f97316]/60 hover:text-[#f97316]"
                              aria-label={`View transaction ${f.sig}`}
                            >
                              <span>Tx</span>
                              <ExternalLinkIcon className="h-3 w-3 shrink-0" />
                            </a>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1d2636] bg-[#06080c]/60 px-4 py-2 font-mono text-[10px] text-[#7c899e]">
                <span>Grades: A &lt;= 25 bps, B &lt;= 75, C &lt;= 150, D &gt; 150</span>
                <span>Dust (&lt;$0.05) reported ungraded</span>
              </div>
            </div>

            <div className="space-y-4">
              <div className="rounded-xl border border-[#1d2636] bg-[#0b0f16] p-4">
                <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7c899e]">
                  What to change
                </h2>
                <ul className="mt-3 space-y-2.5 text-sm text-[#d3dae5]">
                  {data.advice.map((line) => (
                    <li key={line} className="flex gap-2.5">
                      <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-[#f97316]" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl border border-[#1d2636] bg-[#0b0f16] p-4">
                <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7c899e]">
                  Cost by route
                </h2>
                <div className="mt-3 space-y-2">
                  {summary.byRoute.length ? (
                    summary.byRoute.map((r) => (
                      <div key={r.route} className="flex items-center justify-between gap-3 font-mono text-xs">
                        <span className="truncate text-[#a1adbf]">{r.route}</span>
                        <span className="flex shrink-0 items-center gap-3">
                          <span className="text-[#59657a]">{r.count}x</span>
                          <span className={`tabular-nums font-semibold ${bpsTone(r.bps)}`}>
                            {bpsText(r.bps)}
                          </span>
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="font-mono text-xs text-[#59657a]">No priced routes.</p>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#1d2636] bg-[#0b0f16] p-4">
                <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7c899e]">
                  Cost by size
                </h2>
                <div className="mt-3 space-y-2">
                  {pricedBuckets.length ? (
                    pricedBuckets.map((b) => (
                      <div key={b.id} className="flex items-center justify-between gap-3 font-mono text-xs">
                        <span className="text-[#a1adbf]">{b.label}</span>
                        <span className="flex shrink-0 items-center gap-3">
                          <span className="text-[#59657a]">{b.count}x</span>
                          <span className={`tabular-nums font-semibold ${bpsTone(b.bps)}`}>
                            {bpsText(b.bps)}
                          </span>
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="font-mono text-xs text-[#59657a]">No priced fills by size.</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {data.notes.length ? (
            <ul className="space-y-1 rounded-xl border border-[#1d2636] bg-[#0b0f16] px-4 py-3 font-mono text-[11px] text-[#7c899e]">
              {data.notes.map((n) => (
                <li key={n} className="flex gap-2">
                  <span aria-hidden="true">-</span>
                  <span>{n}</span>
                </li>
              ))}
            </ul>
          ) : null}

          <AttributionBanner
            generated={data.fetchedAt}
            subtitle={`${data.fills.length} ${data.fills.length === 1 ? "fill" : "fills"} from ${data.sources.length} source ${data.sources.length === 1 ? "call" : "calls"}, each priced against the candle for its minute`}
          />
        </div>
      ) : null}

      {!data && !loading && !error ? (
        <div className="mt-6 space-y-4">
          <div className="rounded-xl border border-dashed border-[#1d2636] bg-[#0b0f16] px-4 py-10 text-center">
            <p className="font-mono text-sm text-[#f4f5f7]">
              Paste a wallet to see what its last swaps really cost.
            </p>
            <p className="mt-2 font-mono text-xs text-[#7c899e]">
              The audit reads confirmed transactions from Solana RPC and prices each leg with CoinGecko minute candles.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <MotionReveal delay={0.04} className="corvo-card-interactive rounded-xl border border-[#1d2636] bg-[#0b0f16] p-4 hover:border-[#f97316]/50">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f97316]">
                1. Execution cost in bps
              </p>
              <p className="mt-1.5 text-xs text-[#a1adbf]">
                Both paid and received legs are valued at the market candle for the swap minute, isolating price impact, pool fee, and router take.
              </p>
            </MotionReveal>
            <MotionReveal delay={0.08} className="corvo-card-interactive rounded-xl border border-[#1d2636] bg-[#0b0f16] p-4 hover:border-[#f97316]/50">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f97316]">
                2. Rent and fee isolation
              </p>
              <p className="mt-1.5 text-xs text-[#a1adbf]">
                Closed-account ~0.002 SOL rent refunds are stripped so dust exits never look like gains, and network fees are tallied separately.
              </p>
            </MotionReveal>
            <MotionReveal delay={0.12} className="corvo-card-interactive rounded-xl border border-[#1d2636] bg-[#0b0f16] p-4 hover:border-[#f97316]/50">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f97316]">
                3. Route and size breakdown
              </p>
              <p className="mt-1.5 text-xs text-[#a1adbf]">
                Grades every fill A through D, attributes cost by Jupiter or DEX venue, and tracks 5m and 24h post-fill price drift.
              </p>
            </MotionReveal>
          </div>
        </div>
      ) : null}
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
