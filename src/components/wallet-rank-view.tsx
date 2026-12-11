"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ExternalLinkIcon, SearchIcon } from "./icons";
import { AttributionBanner, SourceRequestBadge } from "./source-badge";
import { PercentileGaugeSvg, Premium3DStage } from "./visuals";
import {
  formatBotReason,
  formatCompactNumber,
  formatCompactUsd,
  formatDateTimeUtc,
  shortAddress,
} from "./format";
import { orbTokenUrl } from "@/lib/orb";
import { WalletRankData } from "@/lib/study-schemas";

const CLASS_BADGE: Record<
  NonNullable<WalletRankData["result"]>["classification"],
  { label: string; style: string }
> = {
  REPEAT_WINNER: {
    label: "REPEAT WINNER (2+ TOKENS)",
    style: "border-[#22c55e]/60 bg-[#22c55e]/15 text-[#86efac]",
  },
  ONE_HIT_WINNER: {
    label: "ONE-HIT WINNER (1 TOKEN)",
    style: "border-[#f97316]/60 bg-[#f97316]/15 text-[#fb923c]",
  },
  TRACKED_NON_WINNER: {
    label: "TRACKED NON-WINNER ($0 REALIZED)",
    style: "border-[#2b374d] bg-[#111824] text-[#a1adbf]",
  },
  INFRASTRUCTURE_FLAGGED: {
    label: "INFRASTRUCTURE / BOT FLAGGED",
    style: "border-[#f59e0b]/60 bg-[#f59e0b]/15 text-[#fcd34d]",
  },
  NOT_IN_COHORT: {
    label: "NOT IN TOP-10 TRADER COHORT",
    style: "border-[#ef4444]/50 bg-[#ef4444]/10 text-[#fca5a5]",
  },
};

export function WalletRankView({
  initialData,
  initialAddress = "",
  embedded = false,
}: {
  initialData: WalletRankData;
  initialAddress?: string;
  embedded?: boolean;
}) {
  const [data, setData] = useState<WalletRankData>(initialData);
  const [input, setInput] = useState(
    initialAddress || initialData.result?.address || ""
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function lookupWallet(addr: string) {
    const trimmed = addr.trim();
    if (!trimmed) {
      setError("Paste a Solana wallet address to rank it against the winning cohort.");
      return;
    }
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
      setError("Enter a valid Solana wallet address (32 to 44 base58 characters).");
      return;
    }

    setLoading(true);
    setError(null);
    setInput(trimmed);

    try {
      const res = await fetch(
        `/api/study/wallet?address=${encodeURIComponent(trimmed)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok) {
        const msg =
          json?.issues?.[0]?.message || json?.message || `HTTP ${res.status}`;
        throw new Error(msg);
      }
      setData(json as WalletRankData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rank wallet");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    lookupWallet(input);
  }

  const result = data.result;
  const maxBinCount = result
    ? Math.max(1, ...result.distributionBins.map((b) => b.count))
    : 1;

  return (
    <div className="space-y-5">
      {!embedded && (
        <AttributionBanner
          generated={data.generated}
          subtitle={`Winning cohort benchmark: ${data.cohortStats.totalWinningWallets} winners, ${data.cohortStats.repeatWinners} repeat winners`}
        />
      )}

      <motion.section
        initial={{ opacity: 1, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            {embedded ? (
              <h2 className="text-lg font-bold tracking-tight text-[#f4f5f7]">
                Wallet Rank vs Winning Cohort
              </h2>
            ) : (
              <h1 className="text-xl font-bold tracking-tight text-[#f4f5f7]">
                Wallet Rank vs Winning Cohort
              </h1>
            )}
            <p className="mt-1 text-xs text-[#a1adbf]">
              Paste any Solana wallet address to compute its percentile against{" "}
              {data.cohortStats.totalWinningWallets} winning wallets and inspect its per-token
              realized PnL, trades, and infrastructure flags.
            </p>
          </div>
          <div className="rounded border border-[#1d2636] bg-[#06080c] px-3 py-2 font-mono text-[11px] text-[#a1adbf] tabular-nums">
            Median winner PnL:{" "}
            <span className="font-bold text-[#f4f5f7]">
              {formatCompactUsd(data.cohortStats.medianWinnerPnl)}
            </span>{" "}
            | P90:{" "}
            <span className="font-bold text-[#22c55e]">
              {formatCompactUsd(data.cohortStats.p90WinnerPnl)}
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#7c899e]" />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Paste Solana base58 wallet address..."
              aria-label="Solana wallet address"
              className="w-full rounded border border-[#2b374d] bg-[#06080c] py-2 pl-9 pr-3 font-mono text-xs text-[#f4f5f7] placeholder:text-[#7c899e] focus:border-[#f97316] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="rounded border border-[#f97316] bg-[#f97316] px-4 py-2 font-mono text-xs font-bold text-[#06080c] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {loading ? "Ranking..." : "Rank Wallet"}
          </button>
        </form>

        {data.samples.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <span className="text-[#7c899e]">Cohort samples:</span>
            {data.samples.map((s) => {
              const isExcludedSample = s.flaggedCount > 0;
              return (
                <button
                  key={s.address}
                  type="button"
                  onClick={() => lookupWallet(s.address)}
                  className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 transition-colors ${
                    isExcludedSample
                      ? "border-[#f59e0b]/40 bg-[#f59e0b]/10 text-[#fcd34d] hover:border-[#f59e0b]"
                      : "border-[#1d2636] bg-[#06080c] text-[#a1adbf] hover:border-[#f97316] hover:text-[#f4f5f7]"
                  }`}
                >
                  <span className={isExcludedSample ? "text-[#fcd34d]" : "text-[#f97316]"}>
                    {s.label}:
                  </span>
                  <span>{shortAddress(s.address, 4, 4)}</span>
                  <span className="text-[#7c899e] tabular-nums">
                    {isExcludedSample
                      ? `(excluded, ${s.flaggedCount} ${s.flaggedCount === 1 ? "flag" : "flags"})`
                      : `(${s.cleanWins}W, ${formatCompactUsd(s.cleanRealizedPnl)})`}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {error && (
          <p className="mt-3 rounded border border-[#ef4444]/40 bg-[#ef4444]/10 px-3 py-2 font-mono text-xs text-[#fca5a5]">
            {error}
          </p>
        )}
      </motion.section>

      {!result ? (
        <section className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-5 sm:p-6">
          <div className={embedded ? "space-y-2" : "grid grid-cols-1 items-center gap-5 lg:grid-cols-12"}>
            {!embedded && (
              <div className="lg:col-span-5">
                <Premium3DStage
                  src="/illustrations/wallet-rank-3d.webp"
                  alt="Precision CNC anodized titanium cryptographic seal and orbital telemetry rings"
                  badge="RANK"
                  caption="Cohort Percentile Engine"
                  accent="blue"
                  compact
                  priority
                />
              </div>
            )}
            <div className={embedded ? "space-y-2" : "space-y-2 lg:col-span-7"}>
              <h2 className="text-base font-bold text-[#f4f5f7]">
                Inspect Clean Wins, Realized PnL, and Bot Flags
              </h2>
              <p className="font-mono text-xs leading-relaxed text-[#a1adbf]">
                Select any sample wallet above or paste a Solana address to compute its exact percentile against {data.cohortStats.totalWinningWallets} winning wallets, audit per-token entries, and open its live record on Orb.
              </p>
            </div>
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          <motion.section
            initial={{ opacity: 0.9, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${
                      CLASS_BADGE[result.classification].style
                    }`}
                  >
                    {CLASS_BADGE[result.classification].label}
                  </span>
                  {result.flaggedCount > 0 && (
                    <span className="rounded border border-[#f59e0b]/60 bg-[#f59e0b]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#fcd34d]">
                      {result.flaggedCount} BOT FLAG(S):{" "}
                      {result.botReasons.map(formatBotReason).join(", ")}
                    </span>
                  )}
                </div>
                <div className="break-all font-mono text-sm font-bold text-[#f4f5f7]">
                  {result.address}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {result.inCohort && (
                  <Link
                    href={`/study?wallet=${encodeURIComponent(result.address)}`}
                    className="rounded border border-[#2b374d] bg-[#111824] px-2.5 py-1.5 font-mono text-xs text-[#f4f5f7] hover:border-[#f97316]"
                  >
                    View in Matrix
                  </Link>
                )}
                {result.walletUrl && (
                  <a
                    href={result.walletUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded border border-[#2b374d] bg-[#111824] px-2.5 py-1.5 font-mono text-xs text-[#93c5fd] hover:border-[#0052FF]"
                  >
                    <span>Orb Wallet</span>
                    <ExternalLinkIcon className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 font-mono tabular-nums">
              <div className="rounded border border-[#1d2636] bg-[#06080c] p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[#7c899e]">
                  PnL Percentile (vs Winners)
                </div>
                <div className="mt-2">
                  <PercentileGaugeSvg
                    percentile={result.pnlPercentile}
                    label={
                      result.pnlRank !== null
                        ? `Rank #${result.pnlRank} of ${data.cohortStats.totalWinningWallets} winners`
                        : "0 clean positive-PnL tokens"
                    }
                  />
                </div>
              </div>

              <div className="rounded border border-[#1d2636] bg-[#06080c] p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[#7c899e]">
                  Win-Count Percentile
                </div>
                <div className="mt-1 text-2xl font-bold text-[#f97316]">
                  {result.winsPercentile !== null
                    ? `${result.winsPercentile.toFixed(1)}th`
                    : "N/A"}
                </div>
                <div className="mt-0.5 text-[11px] text-[#a1adbf]">
                  {result.cleanWins} clean wins across {result.cleanTokens} clean tokens
                </div>
              </div>

              <div className="rounded border border-[#1d2636] bg-[#06080c] p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[#7c899e]">
                  Clean Realized PnL
                </div>
                <div className="mt-1 text-2xl font-bold text-[#f4f5f7]">
                  {formatCompactUsd(result.cleanRealizedPnl)}
                </div>
                <div className="mt-0.5 text-[11px] text-[#a1adbf]">
                  Unrealized: {formatCompactUsd(result.totalUnrealizedPnl)}
                </div>
              </div>

              <div className="rounded border border-[#1d2636] bg-[#06080c] p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[#7c899e]">
                  Live Solana Account (RPC)
                </div>
                <div className="mt-1 text-2xl font-bold text-[#93c5fd]">
                  {result.solanaLive?.checked && result.solanaLive.solBalance !== null
                    ? `${result.solanaLive.solBalance.toFixed(3)} SOL`
                    : "--"}
                </div>
                <div className="mt-0.5 text-[11px] text-[#a1adbf]">
                  {result.solanaLive?.checked
                    ? `Slot ${result.solanaLive.slot?.toLocaleString("en-US") ?? "--"} (${
                        result.solanaLive.endpointLabel
                      })`
                    : "RPC balance unavailable"}
                </div>
              </div>
            </div>

            <div className="mt-5 rounded border border-[#1d2636] bg-[#06080c] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                <span className="font-semibold text-[#f4f5f7]">
                  Winning Cohort Realized PnL Distribution ({data.cohortStats.totalWinningWallets}{" "}
                  Winners)
                </span>
                <span className="text-[11px] text-[#a1adbf]">
                  Orange bar = this wallet&apos;s cohort bracket
                </span>
              </div>
              <div className="mt-4 grid grid-cols-3 items-end gap-2 sm:grid-cols-6">
                {result.distributionBins.map((bin) => {
                  const pctHeight = Math.max(8, (bin.count / maxBinCount) * 100);
                  return (
                    <div key={bin.label} className="flex flex-col items-center gap-1.5 font-mono">
                      <span
                        className={`text-[10px] tabular-nums ${
                          bin.containsTarget ? "font-bold text-[#f97316]" : "text-[#a1adbf]"
                        }`}
                      >
                        {bin.count}
                      </span>
                      <div className="flex h-24 w-full items-end rounded-sm border border-[#1d2636] bg-[#0b0f16] p-1">
                        <div
                          style={{ height: `${pctHeight}%` }}
                          className={`w-full rounded-sm transition-all ${
                            bin.containsTarget ? "bg-[#f97316]" : "bg-[#0052FF]/75"
                          }`}
                        />
                      </div>
                      <span
                        className={`text-center text-[10px] ${
                          bin.containsTarget ? "font-bold text-[#f97316]" : "text-[#7c899e]"
                        }`}
                      >
                        {bin.label}
                      </span>
                    </div>
                  );
                })}
              </div>
              <SourceRequestBadge
                endpoint={`/api/study/wallet?address=${encodeURIComponent(result.address)}`}
                label="Rank API"
              />
            </div>
          </motion.section>

          <motion.section
            initial={{ opacity: 0.9, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-5"
          >
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
              Per-Token Record ({result.records.length} appearances)
            </h2>

            {result.records.length === 0 ? (
              <p className="mt-3 font-mono text-xs text-[#a1adbf]">
                This wallet did not appear in the top-10 realized PnL leaderboard of any studied
                Solana token in <code>study.json</code>.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto rounded border border-[#1d2636] bg-[#06080c]">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="border-b border-[#1d2636] text-[10px] uppercase text-[#7c899e]">
                    <tr>
                      <th className="px-3 py-2.5">Cohort</th>
                      <th className="px-3 py-2.5">Token</th>
                      <th className="px-3 py-2.5">Pool Created</th>
                      <th className="px-3 py-2.5 text-right">Realized PnL</th>
                      <th className="px-3 py-2.5 text-right">Unrealized</th>
                      <th className="px-3 py-2.5 text-right">Buys / Sells</th>
                      <th className="px-3 py-2.5 text-right">Balance</th>
                      <th className="px-3 py-2.5">Flag / Status</th>
                      <th className="px-3 py-2.5">Source Request</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1d2636] tabular-nums">
                    {result.records.map((r) => (
                      <tr key={`${r.token}-${r.address}`} className="hover:bg-[#0b0f16]">
                        <td className="px-3 py-2.5">
                          <span className="rounded border border-[#0052FF]/50 bg-[#0052FF]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#93c5fd]">
                            {r.cohort}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-semibold text-[#f4f5f7]">
                          <span className="inline-flex items-center gap-2">
                            <Link
                              href={`/study?view=autopsy&pool=${encodeURIComponent(r.pool)}`}
                              className="hover:text-[#f97316] hover:underline"
                            >
                              {r.symbol}
                            </Link>
                            <a
                              href={orbTokenUrl(r.token)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 text-[10px] font-normal text-[#93c5fd] hover:underline"
                            >
                              <span>Orb</span>
                              <ExternalLinkIcon className="h-2.5 w-2.5" />
                            </a>
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-[#7c899e]">
                          {formatDateTimeUtc(r.created)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-bold ${
                            r.bot
                              ? "text-[#fcd34d]"
                              : r.win
                              ? "text-[#22c55e]"
                              : "text-[#7c899e]"
                          }`}
                        >
                          {formatCompactUsd(r.realized)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#a1adbf]">
                          {formatCompactUsd(r.unrealized)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#a1adbf]">
                          {r.buys} / {r.sells}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#a1adbf]">
                          {formatCompactNumber(r.balance)}
                        </td>
                        <td className="px-3 py-2.5">
                          {r.bot ? (
                            <span className="rounded border border-[#f59e0b]/60 bg-[#f59e0b]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#fcd34d]">
                              BOT: {r.botReasons.map(formatBotReason).join(", ")}
                            </span>
                          ) : r.win ? (
                            <span className="rounded border border-[#22c55e]/50 bg-[#22c55e]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#86efac]">
                              WINNER
                            </span>
                          ) : (
                            <span className="text-[#7c899e]">NON-WIN</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          {r.poolUrl ? (
                            <a
                              href={r.poolUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#93c5fd] hover:underline"
                            >
                              <span>top_traders</span>
                              <ExternalLinkIcon className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-[#7c899e]">top_traders</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </motion.section>
        </div>
      )}
    </div>
  );
}
