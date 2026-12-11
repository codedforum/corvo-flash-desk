"use client";

import { useEffect, useState } from "react";
import {
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  RefreshIcon,
} from "./icons";
import { SourceRequestBadge } from "./source-badge";
import { DeskBrainPanel } from "./desk-brain-panel";
import {
  formatCompactUsd,
  formatDateTimeUtc,
  formatFillBps,
  formatPriceUsd,
  shortAddress,
} from "./format";
import type { GradeFillResponse, PoolTradeRow } from "@/lib/gate-service";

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

        {paidPrice > 0 && (() => {
          const py = yFor(paidPrice);
          const placeBelow = py < 28 || (refPrice > 0 && Math.abs(py - yFor(refPrice)) < 22);
          const boxY = placeBelow ? Math.min(height - 20, py + 4) : Math.max(4, py - 20);
          return (
            <g>
              <line
                x1={padX}
                y1={py}
                x2={width - padX}
                y2={py}
                stroke="#f97316"
                strokeWidth="1.8"
              />
              <rect
                x={width - padX - 152}
                y={boxY}
                width="152"
                height="16"
                rx="3"
                fill="#f97316"
              />
              <text
                x={width - padX - 146}
                y={boxY + 11}
                fill="#06080c"
                fontFamily="ui-monospace, monospace"
                fontSize="9"
                fontWeight="700"
              >
                PAID {formatPriceUsd(paidPrice)}
              </text>
            </g>
          );
        })()}
      </svg>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#a1adbf]">
        <span>Resolution: {gradeData.candleResolution}</span>
        <span>Dashed frame = candle containing fill timestamp</span>
      </div>
    </div>
  );
}

export function FillGraderPanel({
  initialPool = "",
  initialSig = "",
  initialPaid = "",
}: {
  initialPool?: string;
  initialSig?: string;
  initialPaid?: string;
}) {
  const [poolInput, setPoolInput] = useState(initialPool);
  const [sigInput, setSigInput] = useState(initialSig);
  const [paidInput, setPaidInput] = useState(initialPaid);
  const [poolTrades, setPoolTrades] = useState<PoolTradeRow[]>([]);
  const [tradesLoading, setTradesLoading] = useState(false);
  const [gradeLoading, setGradeLoading] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [gradeResult, setGradeResult] = useState<GradeFillResponse | null>(null);
  const [copiedCard, setCopiedCard] = useState(false);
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
    if (initialPool && initialSig) {
      void runFillGrade(initialPool, initialSig, Number(initialPaid || 0) || undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shareCardUrl =
    gradeResult?.graded?.ok && gradeResult.symbol
      ? `/api/card?symbol=${encodeURIComponent(gradeResult.symbol)}&bps=${encodeURIComponent(
          String(gradeResult.graded.bps ?? 0)
        )}&grade=${encodeURIComponent(gradeResult.graded.grade ?? "A")}&source=${encodeURIComponent(
          gradeResult.graded.source ?? "peer_trades_same_second"
        )}`
      : null;

  return (
    <section className="rounded-xl border border-[#1d2636] bg-[#0b0f16] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
            Resolve Solana Signature Against 1s Pool Candle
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
          void runFillGrade(poolInput, sigInput, Number(paidInput || 0));
        }}
        className="grid grid-cols-1 gap-3 lg:grid-cols-12"
      >
        <div className="lg:col-span-4">
          <label htmlFor="grade-pool" className="mb-1 block font-mono text-[10px] uppercase text-[#7c899e]">
            Solana Pool Address
          </label>
          <input
            id="grade-pool"
            type="text"
            value={poolInput}
            onChange={(e) => setPoolInput(e.target.value)}
            placeholder="Pool address..."
            className="min-h-[42px] w-full rounded-md border border-[#2b374d] bg-[#06080c] px-3 py-2 font-mono text-xs text-[#f4f5f7] focus:border-[#0052FF] focus:outline-none"
          />
        </div>
        <div className="lg:col-span-5">
          <label htmlFor="grade-sig" className="mb-1 block font-mono text-[10px] uppercase text-[#7c899e]">
            Transaction Signature
          </label>
          <input
            id="grade-sig"
            type="text"
            value={sigInput}
            onChange={(e) => setSigInput(e.target.value)}
            placeholder="Solana tx signature..."
            className="min-h-[42px] w-full rounded-md border border-[#2b374d] bg-[#06080c] px-3 py-2 font-mono text-xs text-[#f4f5f7] focus:border-[#0052FF] focus:outline-none"
          />
        </div>
        <div className="flex items-end gap-2 lg:col-span-3">
          <div className="flex-1">
            <label htmlFor="grade-paid" className="mb-1 block font-mono text-[10px] uppercase text-[#7c899e]">
              Paid USD (opt.)
            </label>
            <input
              id="grade-paid"
              type="number"
              step="any"
              value={paidInput}
              onChange={(e) => setPaidInput(e.target.value)}
              placeholder="Auto"
              className="min-h-[42px] w-full rounded-md border border-[#2b374d] bg-[#06080c] px-3 py-2 font-mono text-xs text-[#f4f5f7] focus:border-[#0052FF] focus:outline-none"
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

      {gradeResult && gradeResult.graded && (
        <div className="grid grid-cols-1 gap-5 border-t border-[#1d2636] pt-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="grid grid-cols-1 gap-3 font-mono tabular-nums sm:grid-cols-3">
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
                  {gradeResult.graded.ok ? formatFillBps(gradeResult.graded.bps) : gradeResult.graded.reason}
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
                      className="inline-flex min-h-[28px] items-center gap-1 px-1 text-[#93c5fd] hover:underline"
                    >
                      <span>Orb Tx</span>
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

          <div className="space-y-3 rounded-md border border-[#1d2636] bg-[#06080c] p-4 lg:col-span-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
                SVG Share Card
              </span>
              <span className="font-mono text-[11px] text-[#86efac]">Data by CoinGecko API</span>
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
                        await navigator.clipboard.writeText(`${window.location.origin}${shareCardUrl}`);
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
                    <td className="px-3 py-2 text-[#f4f5f7]">{shortAddress(tr.signature, 7, 6)}</td>
                    <td className="px-3 py-2 text-right text-[#f4f5f7]">{formatPriceUsd(tr.priceUsd)}</td>
                    <td className="px-3 py-2 text-right text-[#a1adbf]">{formatCompactUsd(tr.volumeUsd)}</td>
                    <td className="px-3 py-2 text-[#7c899e]">{formatDateTimeUtc(tr.timestamp)}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setSigInput(tr.signature);
                          setPaidInput("");
                          void runFillGrade(poolInput, tr.signature);
                        }}
                        className="min-h-[30px] rounded border border-[#f97316]/60 bg-[#f97316]/15 px-2.5 py-1 text-[11px] font-bold text-[#fb923c] hover:bg-[#f97316] hover:text-[#06080c]"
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

      {recentFills.length > 0 && (
        <div className="border-t border-[#1d2636] pt-4">
          <div className="font-mono text-xs font-bold uppercase tracking-wider text-[#f97316]">
            Recent Graded Fills
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 font-mono text-xs sm:grid-cols-2 lg:grid-cols-3">
            {recentFills.slice(0, 6).map((rf) => (
              <button
                key={rf.id}
                type="button"
                onClick={() => {
                  setPoolInput(rf.pool);
                  setSigInput(rf.sig);
                  void runFillGrade(rf.pool, rf.sig);
                }}
                className="flex min-h-[44px] items-center justify-between gap-2 rounded border border-[#1d2636] bg-[#06080c] px-3 py-2 text-left hover:border-[#f97316]"
              >
                <div className="min-w-0">
                  <div className="font-bold text-[#f4f5f7]">{rf.symbol || "SOL-POOL"}</div>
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
  );
}
