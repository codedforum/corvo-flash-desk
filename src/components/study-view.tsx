"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ExternalLinkIcon, SearchIcon } from "./icons";
import { AttributionBanner, SourceRequestBadge } from "./source-badge";
import { Premium3DStage } from "./visuals";
import {
  formatBotReason,
  formatCompactNumber,
  formatCompactUsd,
  formatDateTimeUtc,
  shortAddress,
} from "./format";
import { orbTokenUrl } from "@/lib/orb";
import {
  CohortId,
  MatrixFilter,
  MatrixWalletRow,
  StudyMatrixData,
} from "@/lib/study-schemas";

const COHORT_BADGE: Record<CohortId, string> = {
  A: "border-[#f97316]/50 bg-[#f97316]/15 text-[#fb923c]",
  B: "border-[#0052FF]/60 bg-[#0052FF]/20 text-[#93c5fd]",
  C: "border-[#22c55e]/50 bg-[#22c55e]/15 text-[#86efac]",
};

export function StudyView({
  initialData,
  embedded = false,
}: {
  initialData: StudyMatrixData;
  embedded?: boolean;
}) {
  const [data, setData] = useState<StudyMatrixData>(initialData);
  const [cohort, setCohort] = useState<"all" | CohortId>(initialData.filters.cohort);
  const [filter, setFilter] = useState<MatrixFilter>(initialData.filters.filter);
  const [search, setSearch] = useState(initialData.filters.search);
  const [tokenFilter, setTokenFilter] = useState(initialData.filters.token);
  const [page, setPage] = useState(initialData.filters.page);
  const [selectedWallet, setSelectedWallet] = useState<MatrixWalletRow | null>(
    initialData.selectedWalletDetail
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);

  async function fetchMatrix(next: {
    cohort: "all" | CohortId;
    filter: MatrixFilter;
    search: string;
    token: string;
    page: number;
    wallet?: string;
  }) {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        cohort: next.cohort,
        filter: next.filter,
        search: next.search,
        token: next.token,
        page: String(next.page),
        perPage: String(data.filters.perPage || 25),
      });
      if (next.wallet) qs.set("wallet", next.wallet);

      const res = await fetch(`/api/study/matrix?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as StudyMatrixData;
      setData(json);
      if (json.selectedWalletDetail) {
        setSelectedWallet(json.selectedWalletDetail);
      } else if (json.wallets.length > 0) {
        setSelectedWallet(json.wallets[0]);
      } else {
        setSelectedWallet(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load matrix");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      if (
        search !== data.filters.search ||
        tokenFilter !== data.filters.token
      ) {
        fetchMatrix({
          cohort,
          filter,
          search,
          token: tokenFilter,
          page: 1,
          wallet: selectedWallet?.address,
        });
      }
    }, 220);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, tokenFilter]);

  function handleCohortChange(nextCohort: "all" | CohortId) {
    setCohort(nextCohort);
    setPage(1);
    fetchMatrix({ cohort: nextCohort, filter, search, token: tokenFilter, page: 1 });
  }

  function handleFilterChange(nextFilter: MatrixFilter) {
    setFilter(nextFilter);
    setPage(1);
    fetchMatrix({ cohort, filter: nextFilter, search, token: tokenFilter, page: 1 });
  }

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    fetchMatrix({ cohort, filter, search, token: tokenFilter, page: nextPage });
  }

  async function copyAddress(addr: string) {
    try {
      await navigator.clipboard.writeText(addr);
      setCopiedAddr(addr);
      setTimeout(() => setCopiedAddr(null), 1400);
    } catch {
      // Clipboard unavailable
    }
  }

  const selectedCells = selectedWallet
    ? Object.values(selectedWallet.cells).sort((a, b) => b.realized - a.realized)
    : [];

  return (
    <div className="space-y-4">
      {!embedded && (
        <AttributionBanner
          generated={data.generated}
          subtitle={`Cohort matrix | ${data.tokens.length} tokens by ${data.totals.matchingWallets} matching wallets`}
        />
      )}

      {/* Controls Bar */}
      <motion.section
        initial={{ opacity: 1, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="rounded-lg border border-[#1d2636] bg-[#0b0f16] p-4 sm:p-5"
      >
        {!embedded && (
          <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
            <div className="min-w-0 space-y-2 lg:col-span-8">
              <h1 className="text-xl font-bold tracking-tight text-[#f4f5f7] sm:text-2xl">
                Study Matrix: Token Cohorts A, B, C × Wallets
              </h1>
              <p className="text-xs leading-relaxed text-[#a1adbf] sm:text-sm">
                Winners (<span className="text-[#86efac]">green</span>) vs Infrastructure flags (
                <span className="text-[#f59e0b]">amber BOT tag</span>, visible per row and excluded
                from clean totals). Click any wallet row to drill into its token ledger.
              </p>
              <div className="font-mono text-[11px] text-[#7c899e] tabular-nums">
                Ceilings: PnL &gt; {formatCompactUsd(data.thresholds.pnlCeilingUsd)} | Bal &gt;{" "}
                {formatCompactNumber(data.thresholds.balanceCeiling)} | Trades &gt;{" "}
                {data.thresholds.tradeCeiling.toLocaleString("en-US")}
              </div>
            </div>
            <div className="min-w-0 lg:col-span-4">
              <Premium3DStage
                src="/illustrations/study-matrix-3d.webp"
                alt="Obsidian crystalline 3D data lattice representing cohorts A, B, and C"
                badge="MATRIX"
                caption="Cross-Cohort Persistence"
                accent="orange"
                compact
                priority
              />
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded border border-[#1d2636] bg-[#06080c] p-0.5 font-mono text-xs">
            {(["all", "A", "B", "C"] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => handleCohortChange(c)}
                className={`rounded px-2.5 py-1 transition-colors ${
                  cohort === c
                    ? "bg-[#f97316] font-bold text-[#06080c]"
                    : "text-[#a1adbf] hover:text-[#f4f5f7]"
                }`}
              >
                {c === "all" ? "All A, B, C" : `Cohort ${c}`}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center rounded border border-[#1d2636] bg-[#06080c] p-0.5 font-mono text-xs">
            {(
              [
                { id: "all", label: "All Wallets" },
                { id: "repeat", label: "Repeat (2+)" },
                { id: "one_hit", label: "One-Hit (1)" },
                { id: "flagged", label: "Bot / Infra Flagged" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleFilterChange(opt.id)}
                className={`rounded px-2.5 py-1 transition-colors ${
                  filter === opt.id
                    ? "bg-[#111824] text-[#f97316] border border-[#f97316]/40"
                    : "text-[#a1adbf] hover:text-[#f4f5f7] border border-transparent"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative w-full min-w-0 sm:flex-1">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#7c899e]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by wallet address or token symbol..."
              aria-label="Filter by wallet address or token symbol"
              className="w-full rounded border border-[#1d2636] bg-[#06080c] py-1.5 pl-8 pr-3 font-mono text-xs text-[#f4f5f7] placeholder:text-[#7c899e] focus:border-[#f97316] focus:outline-none"
            />
          </div>

          {tokenFilter && (
            <button
              type="button"
              onClick={() => {
                setTokenFilter("");
                fetchMatrix({ cohort, filter, search, token: "", page: 1 });
              }}
              className="rounded border border-[#f97316]/50 bg-[#f97316]/15 px-2.5 py-1 font-mono text-xs text-[#fb923c]"
            >
              Token filter: {shortAddress(tokenFilter, 5, 4)} ×
            </button>
          )}
        </div>

        {error && (
          <p className="mt-3 rounded border border-[#ef4444]/40 bg-[#ef4444]/10 px-3 py-2 font-mono text-xs text-[#fca5a5]">
            {error}
          </p>
        )}
      </motion.section>

      {/* Main Split: Matrix Table + Wallet Drilldown */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className="min-w-0 rounded-md border border-[#1d2636] bg-[#0b0f16] xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1d2636] px-4 py-2.5 font-mono text-xs">
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <span className="text-[#f4f5f7] font-semibold">
                {data.totals.matchingWallets.toLocaleString("en-US")} tracked wallets
              </span>
              <span className="text-[#22c55e]">{data.totals.repeatWallets} repeat winners</span>
              <span className="text-[#a1adbf]">{data.totals.oneHitWallets} one-hit winners</span>
              <span className="text-[#f59e0b]">{data.totals.flaggedWallets} w/ bot flag</span>
              {(() => {
                const nonWin =
                  data.totals.matchingWallets -
                  data.totals.repeatWallets -
                  data.totals.oneHitWallets -
                  data.totals.flaggedWallets;
                return nonWin > 0 ? (
                  <span className="text-[#7c899e]">{nonWin} $0/loss</span>
                ) : null;
              })()}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => handlePageChange(page - 1)}
                className="rounded border border-[#2b374d] bg-[#111824] px-2 py-0.5 text-[11px] disabled:opacity-40"
              >
                Prev
              </button>
              <span className="text-[11px] text-[#a1adbf] tabular-nums">
                Page {data.filters.page} / {data.totals.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= data.totals.totalPages || loading}
                onClick={() => handlePageChange(page + 1)}
                className="rounded border border-[#2b374d] bg-[#111824] px-2 py-0.5 text-[11px] disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse font-mono text-[11px]">
              <thead>
                <tr className="border-b border-[#1d2636] bg-[#06080c] text-[#7c899e]">
                  <th className="sticky left-0 z-20 min-w-[165px] sm:min-w-[230px] border-r border-[#1d2636] bg-[#06080c] px-2.5 py-2 text-left sm:px-3">
                    Wallet (Clean Wins / Net PnL)
                  </th>
                  {(() => {
                    const symCounts = new Map<string, number>();
                    for (const tok of data.tokens) {
                      const k = tok.symbol.toLowerCase();
                      symCounts.set(k, (symCounts.get(k) ?? 0) + 1);
                    }
                    return data.tokens.map((t) => {
                      const isDup = (symCounts.get(t.symbol.toLowerCase()) ?? 0) > 1;
                      return (
                        <th
                          key={t.token}
                          title={`${t.symbol} (${shortAddress(t.token, 4, 4)}, Cohort ${t.cohort}), Created ${formatDateTimeUtc(
                            t.created
                          )}, Top1 ${(t.top1Share * 100).toFixed(0)}%`}
                          className="min-w-[78px] border-r border-[#1d2636] px-1.5 py-2 text-center font-normal"
                        >
                          <div className="flex flex-col items-center gap-0.5">
                            <span
                              className={`rounded border px-1 text-[10px] font-bold ${
                                COHORT_BADGE[t.cohort ?? "C"]
                              }`}
                            >
                              {t.cohort}
                            </span>
                            <span className="max-w-[70px] truncate font-semibold text-[#f4f5f7]">
                              {t.symbol}
                            </span>
                            {isDup && (
                              <span className="text-[9px] text-[#7c899e]">
                                {t.token.slice(0, 4)}
                              </span>
                            )}
                          </div>
                        </th>
                      );
                    });
                  })()}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1d2636]">
                {data.wallets.length === 0 ? (
                  <tr>
                    <td
                      colSpan={Math.max(2, data.tokens.length + 1)}
                      className="px-4 py-10 text-center text-xs text-[#7c899e]"
                    >
                      No wallets match the active cohort or filter.
                    </td>
                  </tr>
                ) : (
                  data.wallets.map((w) => {
                    const isSelected = selectedWallet?.address === w.address;
                    return (
                      <tr
                        key={w.address}
                        onClick={() => setSelectedWallet(w)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? "bg-[#111824]" : "hover:bg-[#0e141f]"
                        }`}
                      >
                        <td
                          className={`sticky left-0 z-10 border-r border-[#1d2636] px-2.5 py-2 sm:px-3 ${
                            isSelected ? "bg-[#111824]" : "bg-[#0b0f16]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`font-semibold ${
                                isSelected ? "text-[#f97316]" : "text-[#f4f5f7]"
                              }`}
                            >
                              {shortAddress(w.address, 6, 4)}
                            </span>
                            <div className="flex items-center gap-1">
                              {w.repeat && (
                                <span className="rounded border border-[#22c55e]/50 bg-[#22c55e]/15 px-1 text-[10px] font-bold text-[#86efac] tabular-nums">
                                  {w.cleanWins}W
                                </span>
                              )}
                              {!w.repeat && w.cleanWins === 1 && (
                                <span className="rounded border border-[#2b374d] bg-[#111824] px-1 text-[10px] text-[#a1adbf] tabular-nums">
                                  1W
                                </span>
                              )}
                              {w.flaggedCount > 0 && (
                                <span
                                  title={`Infrastructure flag: ${w.botReasons
                                    .map(formatBotReason)
                                    .join(", ")}`}
                                  className="rounded border border-[#f59e0b]/60 bg-[#f59e0b]/15 px-1 text-[10px] font-bold text-[#fcd34d]"
                                >
                                  BOT×{w.flaggedCount}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between text-[10px] text-[#7c899e] tabular-nums">
                            <span>Clean PnL: {formatCompactUsd(w.cleanRealizedPnl)}</span>
                            <span>{w.cohortsWon.join(", ") || "--"}</span>
                          </div>
                        </td>

                        {data.tokens.map((t) => {
                          const cell = w.cells[t.token];
                          if (!cell) {
                            return (
                              <td
                                key={t.token}
                                className="border-r border-[#1d2636]/50 px-1.5 py-2 text-center text-[#2b374d]"
                              >
                                -
                              </td>
                            );
                          }

                          if (cell.bot) {
                            return (
                              <td
                                key={t.token}
                                title={`FLAGGED INFRA (${cell.botReasons
                                  .map(formatBotReason)
                                  .join(", ")}), Realized ${formatCompactUsd(cell.realized)}`}
                                className="border-r border-[#1d2636] bg-[#f59e0b]/15 px-1.5 py-2 text-center text-[#fcd34d] tabular-nums"
                              >
                                <div className="text-[10px] font-bold">BOT</div>
                                <div>{formatCompactUsd(cell.realized)}</div>
                              </td>
                            );
                          }

                          if (cell.win) {
                            return (
                              <td
                                key={t.token}
                                title={`WIN, Realized ${formatCompactUsd(
                                  cell.realized
                                )}, ${cell.buys}B/${cell.sells}S`}
                                className="border-r border-[#1d2636] bg-[#22c55e]/15 px-1.5 py-2 text-center font-semibold text-[#86efac] tabular-nums"
                              >
                                {formatCompactUsd(cell.realized)}
                              </td>
                            );
                          }

                          return (
                            <td
                              key={t.token}
                              title={`Non-winner, Realized ${formatCompactUsd(cell.realized)}`}
                              className="border-r border-[#1d2636] bg-[#111824]/60 px-1.5 py-2 text-center text-[#7c899e] tabular-nums"
                            >
                              $0
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="border-t border-[#1d2636] px-4 py-2.5">
            <SourceRequestBadge
              endpoint="/api/study/matrix | /onchain/networks/solana/tokens/{token}/top_traders"
              label="Matrix source"
            />
          </div>
        </section>

        {/* Wallet Drilldown Inspector */}
        <aside className="min-w-0 rounded-md border border-[#1d2636] bg-[#0b0f16] p-4 xl:col-span-4">
          {!selectedWallet ? (
            <div className="py-12 text-center font-mono text-xs text-[#7c899e]">
              Select any wallet row in the matrix to inspect its per-token record.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#f97316]">
                    Wallet Drilldown
                  </div>
                  <div className="mt-1 break-all font-mono text-xs font-semibold text-[#f4f5f7]">
                    {selectedWallet.address}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyAddress(selectedWallet.address)}
                  className="shrink-0 rounded border border-[#2b374d] bg-[#111824] px-2 py-1 font-mono text-[10px] text-[#a1adbf] hover:border-[#f97316] hover:text-white"
                >
                  {copiedAddr === selectedWallet.address ? "Copied" : "Copy"}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                {selectedWallet.repeat && (
                  <span className="rounded border border-[#22c55e]/50 bg-[#22c55e]/15 px-2 py-0.5 font-semibold text-[#86efac]">
                    REPEAT WINNER
                  </span>
                )}
                {!selectedWallet.repeat && selectedWallet.cleanWins === 1 && (
                  <span className="rounded border border-[#2b374d] bg-[#111824] px-2 py-0.5 text-[#a1adbf]">
                    ONE-HIT WINNER
                  </span>
                )}
                {selectedWallet.flaggedCount > 0 && (
                  <span className="rounded border border-[#f59e0b]/60 bg-[#f59e0b]/15 px-2 py-0.5 font-semibold text-[#fcd34d]">
                    INFRA FLAG: {selectedWallet.botReasons.map(formatBotReason).join(", ")}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums">
                <div className="rounded border border-[#1d2636] bg-[#06080c] p-2.5">
                  <div className="text-[10px] text-[#7c899e]">Clean Wins / Tokens</div>
                  <div className="mt-0.5 text-base font-bold text-[#22c55e]">
                    {selectedWallet.cleanWins} / {selectedWallet.cleanTokens}
                  </div>
                </div>
                <div className="rounded border border-[#1d2636] bg-[#06080c] p-2.5">
                  <div className="text-[10px] text-[#7c899e]">Clean Realized PnL</div>
                  <div className="mt-0.5 text-base font-bold text-[#f4f5f7]">
                    {formatCompactUsd(selectedWallet.cleanRealizedPnl)}
                  </div>
                </div>
                <div className="rounded border border-[#1d2636] bg-[#06080c] p-2.5">
                  <div className="text-[10px] text-[#7c899e]">Unrealized PnL</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#a1adbf]">
                    {formatCompactUsd(selectedWallet.totalUnrealizedPnl)}
                  </div>
                </div>
                <div className="rounded border border-[#1d2636] bg-[#06080c] p-2.5">
                  <div className="text-[10px] text-[#7c899e]">Total Trades (B+S)</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#a1adbf]">
                    {selectedWallet.totalTrades.toLocaleString("en-US")}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/audit?tab=rank&wallet=${encodeURIComponent(selectedWallet.address)}`}
                  className="inline-flex min-h-[28px] items-center rounded border border-[#f97316] bg-[#f97316] px-3 py-1.5 font-mono text-xs font-bold text-[#06080c] hover:opacity-90"
                >
                  Open in Wallet Rank
                </Link>
                {selectedWallet.walletUrl && (
                  <a
                    href={selectedWallet.walletUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded border border-[#2b374d] bg-[#111824] px-2.5 py-1.5 font-mono text-xs text-[#93c5fd] hover:border-[#0052FF]"
                  >
                    <span>Orb Wallet</span>
                    <ExternalLinkIcon className="h-3 w-3" />
                  </a>
                )}
              </div>

              <div className="space-y-2 border-t border-[#1d2636] pt-3">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#a1adbf]">
                  Per-Token Ledger ({selectedCells.length})
                </div>
                <div className="max-h-[380px] space-y-2 overflow-y-auto pr-1">
                  {selectedCells.map((cell) => (
                    <div
                      key={cell.token}
                      className="rounded border border-[#1d2636] bg-[#06080c] p-3 font-mono text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded border px-1 text-[10px] font-bold ${
                              COHORT_BADGE[cell.cohort]
                            }`}
                          >
                            {cell.cohort}
                          </span>
                          <span className="font-bold text-[#f4f5f7]">{cell.symbol}</span>
                          <a
                            href={orbTokenUrl(cell.token)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-[10px] text-[#93c5fd] hover:underline"
                          >
                            <span>Orb Token</span>
                            <ExternalLinkIcon className="h-2.5 w-2.5" />
                          </a>
                        </div>
                        <span
                          className={`font-bold tabular-nums ${
                            cell.bot
                              ? "text-[#fcd34d]"
                              : cell.win
                              ? "text-[#86efac]"
                              : "text-[#7c899e]"
                          }`}
                        >
                          {formatCompactUsd(cell.realized)}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#a1adbf] tabular-nums">
                        <span>
                          {cell.buys} buys / {cell.sells} sells
                        </span>
                        <span>Bal: {formatCompactNumber(cell.balance)}</span>
                        <span>Unrealized: {formatCompactUsd(cell.unrealized)}</span>
                      </div>

                      {cell.bot && (
                        <div className="mt-1.5 rounded border border-[#f59e0b]/40 bg-[#f59e0b]/10 px-2 py-1 text-[10px] text-[#fcd34d]">
                          Excluded from stats: {cell.botReasons.map(formatBotReason).join(", ")}
                        </div>
                      )}

                      <SourceRequestBadge
                        endpoint={cell.sourceEndpoint}
                        poolUrl={cell.poolUrl}
                        label="Request"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
