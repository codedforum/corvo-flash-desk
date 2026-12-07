"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ExternalLinkIcon } from "./icons";
import { bpsPhrase } from "../../lib/proof-fills.mjs";
import type { ProofFill } from "@/lib/proof-fills";

const GRADE_STYLE: Record<string, string> = {
  A: "border-[#22c55e]/60 bg-[#22c55e]/15 text-[#86efac]",
  B: "border-[#f97316]/60 bg-[#f97316]/15 text-[#fb923c]",
  C: "border-[#f59e0b]/60 bg-[#f59e0b]/15 text-[#fcd34d]",
  D: "border-[#ef4444]/50 bg-[#ef4444]/10 text-[#fca5a5]",
};

function tone(bps: number) {
  if (bps <= 25) return "text-[#86efac]";
  if (bps <= 75) return "text-[#fb923c]";
  if (bps <= 150) return "text-[#fcd34d]";
  return "text-[#fca5a5]";
}

export function ProofFillsStrip({ fills, total }: { fills: ProofFill[]; total?: number }) {
  if (!fills.length) return null;
  return (
    <section
      aria-label="Graded mainnet fills"
      className="rounded-lg border border-[#1d2636] bg-[#0b0f16] px-3 py-2.5 sm:px-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="signal-dot h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#7c899e]">
            Graded on mainnet
          </span>
          <span className="font-mono text-[11px] text-[#59657a]">
            {(total ?? fills.length) > fills.length
              ? `showing ${fills.length} of ${total}, newest first`
              : `${fills.length} ${fills.length === 1 ? "fill" : "fills"}, newest first`}
          </span>
        </div>
        <Link
          href="/audit"
          className="inline-flex min-h-[28px] items-center px-1.5 font-mono text-[11px] text-[#fb923c] hover:text-[#f97316] hover:underline"
        >
          Audit any wallet
        </Link>
      </div>

      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
        {fills.map((f, idx) => (
          <motion.div
            key={f.sig}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: Math.min(idx * 0.04, 0.24), ease: [0.16, 1, 0.3, 1] }}
            className="corvo-card-interactive flex min-w-[190px] shrink-0 flex-col gap-1 rounded-md border border-[#1d2636] bg-[#06080c] px-2.5 py-2 hover:border-[#2b374d]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-sm font-semibold text-[#f4f5f7]">{f.symbol}</span>
              <span className={`inline-flex min-w-6 justify-center rounded border px-1.5 py-0.5 font-mono text-[10px] ${GRADE_STYLE[f.grade] ?? "border-[#2b374d] text-[#a1adbf]"}`}>
                {f.grade || "n/a"}
              </span>
            </div>
            <span className={`font-mono text-xs tabular-nums font-semibold ${tone(f.bps)}`}>
              {String(f.side || "").toUpperCase()} {bpsPhrase(f.bps)}
            </span>
            <span className="font-mono text-[10px] text-[#59657a]">{f.reference}</span>
            <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px]">
              <Link href={f.gradeHref} className="inline-flex min-h-[28px] items-center px-1 text-[#93c5fd] hover:underline">
                Grade
              </Link>
              <a
                href={f.txUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[28px] items-center gap-0.5 px-1 text-[#7c899e] hover:text-[#f97316]"
              >
                Tx <ExternalLinkIcon className="h-3 w-3" />
              </a>
            </div>
          </motion.div>
        ))}
      </div>
    </section>
  );
}
