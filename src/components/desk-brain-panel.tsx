"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import type { DeskBrainBrief } from "@/lib/brain-service";

export function DeskBrainPanel({
  mode,
  subject,
  facts,
}: {
  mode: "gate" | "grade" | "autopsy";
  subject: string;
  facts: Record<string, unknown>;
}) {
  const [loading, setLoading] = useState(false);
  const [brief, setBrief] = useState<DeskBrainBrief | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setBrief(null);
    setError(null);
  }, [mode, subject]);

  async function runBrain() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/brain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, subject, facts }),
      });
      const json = (await res.json()) as DeskBrainBrief & { message?: string };
      if (!res.ok) {
        throw new Error(json.message || `HTTP ${res.status}`);
      }
      setBrief(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Desk Brain request failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-md border border-[#1d2636] bg-[#06080c] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#93c5fd]">
            Desk Brain Analyst Read
          </h3>
          <p className="mt-0.5 text-[11px] text-[#7c899e]">
            On-demand synthesis via RelayStation (with server fallback) over the exact CoinGecko fields shown on screen.
          </p>
        </div>

        <button
          type="button"
          onClick={runBrain}
          disabled={loading}
          className="inline-flex min-h-[36px] items-center rounded border border-[#0052FF]/60 bg-[#0052FF]/15 px-3 py-1.5 font-mono text-xs font-semibold text-[#93c5fd] transition-colors hover:bg-[#0052FF] hover:text-[#f4f5f7] disabled:opacity-50"
        >
          {loading ? "Analyzing Fields..." : brief ? "Refresh Brief" : "Ask Desk Brain"}
        </button>
      </div>

      {loading && (
        <div className="mt-3 space-y-2" aria-busy="true">
          <div className="h-4 w-2/3 animate-pulse rounded bg-[#111824]" />
          <div className="h-10 w-full animate-pulse rounded bg-[#111824]" />
        </div>
      )}

      {error && (
        <p className="mt-3 rounded border border-[#ef4444]/40 bg-[#ef4444]/10 px-3 py-2 font-mono text-xs text-[#fca5a5]">
          {error}
        </p>
      )}

      {brief && !brief.available && (
        <p className="mt-3 rounded border border-[#1d2636] bg-[#0b0f16] px-3 py-2 font-mono text-xs text-[#a1adbf]">
          {brief.reason || "Desk Brain is unavailable on this host."}
        </p>
      )}

      {brief && brief.available && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="mt-3 space-y-3 border-t border-[#1d2636] pt-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono text-sm font-bold text-[#f4f5f7]">{brief.headline}</div>
            <span className="rounded border border-[#1d2636] bg-[#0b0f16] px-2 py-0.5 font-mono text-[10px] text-[#7c899e]">
              {brief.model} {brief.cached ? "(cached)" : "(live)"}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[#a1adbf]">{brief.riskThesis}</p>
          <div className="rounded border border-[#f97316]/40 bg-[#f97316]/10 px-3 py-2 font-mono text-xs text-[#fb923c]">
            Action: {brief.executionAction}
          </div>
          {brief.observations.length > 0 && (
            <ul className="space-y-1 font-mono text-[11px] text-[#a1adbf]">
              {brief.observations.map((obs, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="text-[#0052FF]">-</span>
                  <span>{obs}</span>
                </li>
              ))}
            </ul>
          )}
        </motion.div>
      )}
    </div>
  );
}
