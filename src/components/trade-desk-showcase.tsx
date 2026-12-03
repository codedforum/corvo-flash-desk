"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertTriangleIcon, CheckCircleIcon, RefreshIcon, ShieldLockIcon } from "./icons";
import { Premium3DStage } from "./visuals";
import {
  formatCompactUsd,
  formatDurationCompact,
  formatGateCheckValue,
  formatPriceUsd,
} from "./format";

type Candidate = {
  token: string;
  symbol: string;
  name: string;
  pool: string;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  createdAt: string | null;
};

type CandidatesResponse = { candidates: Candidate[]; fetchedAt: string };

type GateCheck = { id: string; label: string; pass: boolean; value: unknown; limit?: unknown };

type GateResponse = {
  found: boolean;
  symbol?: string;
  verdictStatus: "UNLOCKED" | "SIZE_DOWN" | "LOCKED";
  checks: GateCheck[];
  failed: string[];
  quoteCheck?: { available: boolean; gapBps?: number | null; note?: string | null } | null;
  fetchedAt: string;
};

const POLL_MS = 15_000;
const GATE_SIZE_USD = 100;
const EASE = [0.16, 1, 0.3, 1] as const;

const VERDICT = {
  UNLOCKED: { label: "Buy unlocked", tone: "text-[#4ade80] bg-[#22c55e]/10 border-[#22c55e]/40" },
  SIZE_DOWN: { label: "Size down", tone: "text-[#fbbf24] bg-[#f59e0b]/10 border-[#f59e0b]/40" },
  LOCKED: { label: "Buy locked", tone: "text-[#fca5a5] bg-[#ef4444]/10 border-[#ef4444]/45" },
} as const;

const FLOW = [
  {
    title: "Pick a pool",
    body: "CoinGecko's megafilter lists young Solana pools that clear a liquidity floor, real 24h volume and a good GT score. That list is the tape above.",
    source: "/onchain/pools/megafilter",
  },
  {
    title: "Run the gate",
    body: "Mint and freeze authority, top 10 holders outside the pool, developer holding, pool age, liquidity and your size against depth. Any failure locks the buy button.",
    source: "/onchain/networks/solana/tokens/{mint}/info, /top_holders",
  },
  {
    title: "Compare routes",
    body: "Jupiter and Definitive Flash quote the same size side by side, best output on top. If the route sits too far above CoinGecko's price, the gate tells you to size down.",
    source: "/onchain/simple/networks/solana/token_price",
  },
  {
    title: "Sign in your wallet",
    body: "Phantom, Solflare, Backpack or OKX signs the swap. Market or limit, with per-trade and daily caps and a kill switch in front of the button.",
    source: "Solana mainnet transaction",
  },
  {
    title: "Grade the fill",
    body: "The signature is graded against the 1-second CoinGecko candle and same-second peer trades, so you see in basis points whether you paid the market or paid a quote.",
    source: "/onchain/networks/solana/pools/{pool}/ohlcv/second",
  },
] as const;

const DESK = [
  ["Market and limit orders", "Limit targets draw on the chart, open orders cancel from the ledger."],
  ["Candles from CoinGecko", "1m, 5m, 15m and 1h OHLCV with volume, spot line and limit line."],
  ["Search any Solana mint", "Definitive Flash and CoinGecko pool search, merged in one box."],
  ["Exact approvals", "SPL approve for the exact amount only, plus a scanner to revoke old ones."],
  ["Portfolio and deposit", "SOL, SPL and Token-2022 balances, and a QR to fund the signer."],
  ["Paper mode", "Run the whole flow with zero mainnet spend before you trust it."],
] as const;

function ageMinutes(createdAt: string | null): number | null {
  if (!createdAt) return null;
  const t = Date.parse(createdAt);
  return Number.isFinite(t) ? (Date.now() - t) / 60_000 : null;
}

function quoteLine(g: GateResponse): string {
  const q = g.quoteCheck;
  if (!q?.available || q.gapBps === null || q.gapBps === undefined) {
    return "No route quote at this size, so the price check is skipped and the seven rules decide.";
  }
  if (q.gapBps > 100) return `The route is ${q.gapBps} bps above CoinGecko's price, so the desk says size down.`;
  if (q.gapBps > 0) return `The route is ${q.gapBps} bps above CoinGecko's price, inside the 100 bps limit.`;
  if (q.gapBps === 0) return "The route matches CoinGecko's price.";
  return `The route is ${-q.gapBps} bps below CoinGecko's price, so you pay less than the reference.`;
}

function pct(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return "--";
  const s = Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1);
  return `${v > 0 ? "+" : ""}${s}%`;
}

export function TradeDeskShowcase() {
  const reduced = useReducedMotion();
  const [tape, setTape] = useState<Candidate[]>([]);
  const [tapeAt, setTapeAt] = useState<number | null>(null);
  const [tapeState, setTapeState] = useState<"loading" | "ready" | "error">("loading");
  const [flash, setFlash] = useState<Record<string, { dir: "up" | "down"; n: number }>>({});
  const [now, setNow] = useState(() => Date.now());
  const [showAll, setShowAll] = useState(false);
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [gate, setGate] = useState<GateResponse | null>(null);
  const [gateState, setGateState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const prices = useRef<Map<string, number>>(new Map());
  const gateReq = useRef(0);
  const flowRef = useRef<HTMLOListElement | null>(null);

  useEffect(() => {
    const el = flowRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const set = () => el.style.setProperty("--corvo-flow-travel", `${Math.max(0, el.clientHeight - 88)}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const loadTape = useCallback(async () => {
    try {
      const res = await fetch("/api/gate/candidates", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const json = (await res.json()) as CandidatesResponse;
      const rows = Array.isArray(json.candidates) ? json.candidates : [];
      const moved: Record<string, "up" | "down"> = {};
      for (const r of rows) {
        const before = prices.current.get(r.token);
        if (before !== undefined && r.priceUsd !== null && r.priceUsd !== before) {
          moved[r.token] = r.priceUsd > before ? "up" : "down";
        }
        if (r.priceUsd !== null) prices.current.set(r.token, r.priceUsd);
      }
      if (Object.keys(moved).length) {
        setFlash((f) => {
          const next = { ...f };
          for (const [k, dir] of Object.entries(moved)) next[k] = { dir, n: (f[k]?.n ?? 0) + 1 };
          return next;
        });
      }
      setTape(rows);
      setTapeAt(Date.parse(json.fetchedAt) || Date.now());
      setTapeState("ready");
    } catch {
      setTapeState((s) => (s === "ready" ? "ready" : "error"));
    }
  }, []);

  const runGate = useCallback(async (c: Candidate) => {
    const id = ++gateReq.current;
    setSelected(c);
    setGateState("loading");
    try {
      const res = await fetch(`/api/gate?token=${encodeURIComponent(c.token)}&size=${GATE_SIZE_USD}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(String(res.status));
      const json = (await res.json()) as GateResponse;
      if (id !== gateReq.current) return;
      if (!json.found || !Array.isArray(json.checks)) throw new Error("not found");
      setGate(json);
      setGateState("ready");
    } catch {
      if (id === gateReq.current) setGateState("error");
    }
  }, []);

  useEffect(() => {
    loadTape();
    const poll = setInterval(loadTape, POLL_MS);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [loadTape]);

  useEffect(() => {
    if (!selected && tape.length) runGate(tape[0]);
  }, [tape, selected, runGate]);

  const rows = showAll ? tape : tape.slice(0, 8);
  const ago = tapeAt ? Math.max(0, Math.round((now - tapeAt) / 1000)) : null;
  const verdict = gate ? VERDICT[gate.verdictStatus] : null;
  const rise = reduced ? 0 : 18;

  return (
    <div className="space-y-5">
      {/* Live desk: tape and gate */}
      <section
        aria-labelledby="desk-heading"
        className="overflow-hidden rounded-lg border border-[#1d2636] bg-[#0b0f16]"
      >
        <div className="grid grid-cols-1 gap-6 p-4 sm:p-6 lg:grid-cols-12">
          <motion.div
            initial={{ opacity: 0, y: rise }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.5, ease: EASE }}
            className="min-w-0 space-y-4 lg:col-span-5"
          >
            <h2 id="desk-heading" className="text-2xl font-bold tracking-tight text-[#f4f5f7] text-balance sm:text-3xl">
              Every buy passes the gate before you can sign it.
            </h2>
            <p className="max-w-xl text-sm leading-relaxed text-[#c3ccd9]">
              The Trade Desk is a Solana terminal built around one rule: the buy button stays locked until
              CoinGecko&apos;s token and holder data clear a published gate. Pick any pool on the live tape and
              watch the same check the desk runs.
            </p>

            <dl className="space-y-2 text-sm">
              {(Object.keys(VERDICT) as Array<keyof typeof VERDICT>).map((k) => (
                <div key={k} className="flex items-start gap-3">
                  <dt
                    className={`mt-0.5 inline-flex min-w-[108px] justify-center rounded border px-2 py-0.5 font-mono text-xs font-bold ${VERDICT[k].tone}`}
                  >
                    {VERDICT[k].label}
                  </dt>
                  <dd className="text-[#a1adbf]">
                    {k === "UNLOCKED"
                      ? "All seven checks pass and the route agrees with CoinGecko's price."
                      : k === "SIZE_DOWN"
                      ? "Checks pass, but the route quote is over 100 bps above CoinGecko. Trade smaller."
                      : "A check failed. The button stays disabled and the failing rule is named."}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap">
              <Link
                href={selected ? `/trade?token=${encodeURIComponent(selected.token)}` : "/trade"}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-md border border-[#f97316] bg-[#f97316] px-4 py-2 font-mono text-xs font-bold text-[#06080c] transition-transform hover:-translate-y-0.5 active:translate-y-0 sm:flex-none"
              >
                <ShieldLockIcon className="h-4 w-4" />
                <span>{selected ? `Trade ${selected.symbol} on the desk` : "Open the Trade Desk"}</span>
              </Link>
              <Link
                href="/methodology"
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-md border border-[#2b374d] bg-[#111824] px-4 py-2 font-mono text-xs font-semibold text-[#f4f5f7] transition-colors hover:border-[#0052FF] hover:text-[#93c5fd] sm:flex-none"
              >
                Read the gate rules
              </Link>
            </div>

            <div className="hidden pt-2 lg:block">
              <Premium3DStage
                src="/illustrations/trade-gate-3d.webp"
                alt="A glass gate with seven lit bars and a token waiting to pass through"
                badge="GATE"
                caption="Seven checks, then the signature"
                accent="blue"
              />
            </div>
          </motion.div>

          <div className="min-w-0 lg:col-span-7">
            <div className="rounded-md border border-[#1d2636] bg-[#06080c]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1d2636] px-3 py-2.5">
                <h3 className="text-sm font-semibold text-[#f4f5f7]">Solana pools CoinGecko is screening now</h3>
                <span className="inline-flex items-center gap-2 font-mono text-[11px] text-[#a1adbf]" aria-live="polite">
                  <span className="relative flex h-2 w-2">
                    {!reduced && tapeState === "ready" && (
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#22c55e] opacity-60" />
                    )}
                    <span
                      className={`relative inline-flex h-2 w-2 rounded-full ${
                        tapeState === "error" ? "bg-[#ef4444]" : "bg-[#22c55e]"
                      }`}
                    />
                  </span>
                  {tapeState === "loading"
                    ? "Loading tape"
                    : tapeState === "error"
                    ? "Tape offline"
                    : `Live, updated ${ago ?? 0}s ago`}
                </span>
              </div>

              {tapeState === "error" && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-6 text-sm text-[#c3ccd9]">
                  <span>The CoinGecko screen did not answer. The desk still trades any mint you paste.</span>
                  <button
                    type="button"
                    onClick={() => {
                      setTapeState("loading");
                      loadTape();
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#2b374d] px-3 font-mono text-xs text-[#f4f5f7] hover:border-[#f97316]"
                  >
                    <RefreshIcon className="h-3.5 w-3.5" /> Try again
                  </button>
                </div>
              )}

              {tapeState === "loading" && (
                <ul aria-hidden className="divide-y divide-[#141b27]">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <li key={i} className="h-11 animate-pulse bg-[#0b0f16]/60" />
                  ))}
                </ul>
              )}

              {tapeState === "ready" && tape.length === 0 && (
                <p className="px-3 py-6 text-sm text-[#c3ccd9]">
                  No pool clears the screen this minute. The desk still trades any mint you paste.
                </p>
              )}

              {tapeState === "ready" && tape.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-0 font-mono text-xs tabular-nums">
                    <thead className="text-left text-[11px] text-[#8c98ad]">
                      <tr>
                        <th scope="col" className="px-3 py-2 font-medium">Pool</th>
                        <th scope="col" className="px-3 py-2 text-right font-medium">Price</th>
                        <th scope="col" className="px-3 py-2 text-right font-medium">24h</th>
                        <th scope="col" className="hidden px-3 py-2 text-right font-medium sm:table-cell">Liquidity</th>
                        <th scope="col" className="hidden px-3 py-2 text-right font-medium md:table-cell">Age</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((c) => {
                        const active = selected?.token === c.token;
                        const f = flash[c.token];
                        const ch = c.priceChange24hPct;
                        return (
                          <tr
                            key={c.token}
                            className={`border-t border-[#141b27] transition-colors ${
                              active ? "bg-[#f97316]/10" : "hover:bg-[#111824]"
                            }`}
                          >
                            <td className="px-3 py-0">
                              <button
                                type="button"
                                onClick={() => runGate(c)}
                                aria-pressed={active}
                                className="flex min-h-[44px] w-full items-center gap-2 text-left font-bold text-[#f4f5f7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f97316]"
                              >
                                <span
                                  className={`h-4 w-0.5 rounded ${active ? "bg-[#f97316]" : "bg-transparent"}`}
                                  aria-hidden
                                />
                                <span className="max-w-[9ch] truncate">{c.symbol}</span>
                                <span className="sr-only">Run the gate on {c.symbol}</span>
                              </button>
                            </td>
                            <td className="px-3 py-0 text-right">
                              <span
                                key={f ? `${f.dir}-${f.n}` : "still"}
                                className={`inline-block rounded px-1 text-[#f4f5f7] ${
                                  f && !reduced ? (f.dir === "up" ? "corvo-tick-up" : "corvo-tick-down") : ""
                                }`}
                              >
                                {formatPriceUsd(c.priceUsd)}
                              </span>
                            </td>
                            <td
                              className={`px-3 py-0 text-right ${
                                ch === null ? "text-[#8c98ad]" : ch >= 0 ? "text-[#4ade80]" : "text-[#f87171]"
                              }`}
                            >
                              {pct(ch)}
                            </td>
                            <td className="hidden px-3 py-0 text-right text-[#c3ccd9] sm:table-cell">
                              {formatCompactUsd(c.liquidityUsd)}
                            </td>
                            <td className="hidden px-3 py-0 text-right text-[#a1adbf] md:table-cell">
                              {formatDurationCompact(ageMinutes(c.createdAt))}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {tapeState === "ready" && tape.length > 8 && (
                <button
                  type="button"
                  onClick={() => setShowAll((v) => !v)}
                  className="block min-h-[40px] w-full border-t border-[#1d2636] font-mono text-[11px] text-[#93c5fd] hover:bg-[#111824]"
                >
                  {showAll ? "Show fewer pools" : `Show all ${tape.length} pools`}
                </button>
              )}
            </div>

            {/* Gate result for the selected pool */}
            <div className="mt-3 rounded-md border border-[#1d2636] bg-[#06080c] p-3" aria-live="polite">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#f4f5f7]">
                  {selected ? `Gate on ${selected.symbol}, $${GATE_SIZE_USD} buy` : "Gate"}
                </h3>
                {gateState === "ready" && verdict && (
                  <motion.span
                    key={`${gate?.fetchedAt}-${selected?.token}`}
                    initial={{ opacity: 0, scale: reduced ? 1 : 0.85 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: reduced ? 0 : 0.7, duration: 0.3, ease: EASE }}
                    className={`rounded border px-2 py-0.5 font-mono text-xs font-bold ${verdict.tone}`}
                  >
                    {verdict.label}
                  </motion.span>
                )}
              </div>

              {gateState === "loading" && (
                <p className="mt-3 flex items-center gap-2 font-mono text-xs text-[#a1adbf]">
                  <RefreshIcon className={`h-3.5 w-3.5 ${reduced ? "" : "animate-spin"}`} />
                  Checking {selected?.symbol} against seven rules with CoinGecko token and holder data
                </p>
              )}

              {gateState === "error" && (
                <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-[#fca5a5]">
                  <span>The gate could not reach CoinGecko for {selected?.symbol}.</span>
                  <button
                    type="button"
                    onClick={() => selected && runGate(selected)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#2b374d] px-3 font-mono text-xs text-[#f4f5f7] hover:border-[#f97316]"
                  >
                    <RefreshIcon className="h-3.5 w-3.5" /> Check again
                  </button>
                </div>
              )}

              <AnimatePresence mode="wait">
                {gateState === "ready" && gate && (
                  <motion.div
                    key={`${gate.fetchedAt}-${selected?.token}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                  >
                    <ul className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {gate.checks.map((chk, i) => (
                        <motion.li
                          key={chk.id}
                          initial={{ opacity: 0, x: reduced ? 0 : -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: reduced ? 0 : i * 0.08, duration: 0.3, ease: EASE }}
                          className="flex min-h-[36px] items-center justify-between gap-3 rounded bg-[#0b0f16] px-2.5 py-1.5 text-xs"
                        >
                          <span className="flex min-w-0 items-center gap-2 text-[#c3ccd9]">
                            {chk.pass ? (
                              <CheckCircleIcon className="h-3.5 w-3.5 shrink-0 text-[#22c55e]" />
                            ) : (
                              <AlertTriangleIcon className="h-3.5 w-3.5 shrink-0 text-[#ef4444]" />
                            )}
                            <span className="truncate">{chk.label}</span>
                          </span>
                          <span
                            className={`shrink-0 font-mono font-bold tabular-nums ${
                              chk.pass ? "text-[#f4f5f7]" : "text-[#fca5a5]"
                            }`}
                          >
                            {formatGateCheckValue(chk.id, chk.value)}
                          </span>
                        </motion.li>
                      ))}
                    </ul>
                    <p className="mt-2.5 text-xs leading-relaxed text-[#a1adbf]">
                      {quoteLine(gate)}{" "}
                      Checked {new Date(gate.fetchedAt).toISOString().slice(11, 19)} UTC. Gate is our rule, fields are
                      CoinGecko.
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </section>

      {/* The trade, from pool to graded fill */}
      <section
        aria-labelledby="flow-heading"
        className="rounded-lg border border-[#1d2636] bg-[#0b0f16]"
      >
        <div className="grid grid-cols-1 gap-6 p-4 sm:p-6 lg:grid-cols-12">
          <div className="min-w-0 space-y-4 lg:col-span-5 lg:sticky lg:top-24 lg:self-start">
            <h2 id="flow-heading" className="text-2xl font-bold tracking-tight text-[#f4f5f7] text-balance sm:text-3xl">
              From pool to graded fill in five moves.
            </h2>
            <p className="max-w-xl text-sm leading-relaxed text-[#c3ccd9]">
              Most terminals stop at the swap. This one starts earlier, with the risk check, and ends later, with a
              grade of what you actually paid.
            </p>
            <Premium3DStage
              className="lg:hidden"
              src="/illustrations/trade-gate-3d.webp"
              alt="A glass gate with seven lit bars and a token waiting to pass through"
              badge="GATE"
              caption="Seven checks, then the signature"
              accent="blue"
            />
          </div>

          <ol ref={flowRef} className="relative min-w-0 space-y-3 lg:col-span-7">
            <span aria-hidden className="absolute bottom-6 left-[15px] top-6 w-px bg-[#1d2636]" />
            {!reduced && (
              <span aria-hidden className="corvo-flow-pulse absolute left-[13px] top-6 h-10 w-[5px] rounded-full bg-[#f97316]" />
            )}
            {FLOW.map((s, i) => (
              <motion.li
                key={s.title}
                initial={{ opacity: 0, y: rise }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-60px" }}
                transition={{ delay: reduced ? 0 : i * 0.07, duration: 0.45, ease: EASE }}
                className="relative grid grid-cols-[32px_minmax(0,1fr)] gap-3"
              >
                <span
                  aria-hidden
                  className="relative z-10 mt-1 grid h-8 w-8 place-items-center rounded-full border border-[#2b374d] bg-[#06080c] font-mono text-xs font-bold text-[#f97316]"
                >
                  {i + 1}
                </span>
                <div className="rounded-md bg-[#06080c] p-3 sm:p-4">
                  <h3 className="text-base font-semibold text-[#f4f5f7]">{s.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-[#c3ccd9]">{s.body}</p>
                  <p className="mt-2 break-words font-mono text-[11px] text-[#7c899e]">{s.source}</p>
                </div>
              </motion.li>
            ))}
          </ol>
        </div>

        <div className="rounded-b-lg border-t border-[#1d2636] bg-[#06080c]/60 p-4 sm:p-6">
          <h3 className="text-base font-semibold text-[#f4f5f7]">Also on the desk</h3>
          <dl className="mt-3 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {DESK.map(([t, d]) => (
              <div key={t} className="min-w-0">
                <dt className="text-sm font-semibold text-[#f4f5f7]">{t}</dt>
                <dd className="mt-0.5 text-sm leading-relaxed text-[#a1adbf]">{d}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Link
              href="/trade"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-[#f97316] bg-[#f97316] px-5 py-2 font-mono text-xs font-bold text-[#06080c] transition-transform hover:-translate-y-0.5 active:translate-y-0"
            >
              Open the Trade Desk
            </Link>
            <span className="text-xs text-[#8c98ad]">Not financial advice. Paper mode needs no wallet.</span>
          </div>
        </div>
      </section>
    </div>
  );
}
