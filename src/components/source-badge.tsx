"use client";

import { ExternalLinkIcon } from "./icons";

export function SourceRequestBadge({
  endpoint,
  poolUrl,
  label = "Source request",
}: {
  endpoint: string;
  poolUrl?: string | null;
  label?: string;
}) {
  return (
    <div className="mt-2.5 flex min-w-0 max-w-full flex-wrap items-center gap-2 font-mono text-[11px] text-[#7c899e]">
      <span
        className="inline-flex min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded border border-[#1d2636] bg-[#06080c] px-2 py-0.5 text-[#a1adbf]"
        title={endpoint}
      >
        <span className="shrink-0 text-[#f97316]">{label}:</span>
        <span className="min-w-0 truncate">{endpoint}</span>
      </span>
      {poolUrl && (
        <a
          href={poolUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded border border-[#1d2636] bg-[#06080c] px-2 py-0.5 text-[#93c5fd] transition-colors hover:border-[#0052FF]/70 hover:text-[#f4f5f7]"
        >
          <span>GeckoTerminal</span>
          <ExternalLinkIcon className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}

export function AttributionBanner({
  generated,
  subtitle,
}: {
  generated?: string;
  subtitle?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#1d2636] bg-[#0b0f16] px-3.5 py-2.5 font-mono text-[11px]">
      <div className="flex flex-wrap items-center gap-2.5 text-[#a1adbf]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#f97316]">
          <span className="signal-dot h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
          <span>Data by CoinGecko API</span>
        </span>
        {subtitle && (
          <>
            <span className="text-[#2b374d]" aria-hidden="true">
              /
            </span>
            <span>{subtitle}</span>
          </>
        )}
      </div>
      {generated && (
        <span className="text-[#7c899e] tabular-nums">
          Snapshot {new Date(generated).toISOString().replace("T", " ").slice(0, 19)} UTC
        </span>
      )}
    </div>
  );
}
