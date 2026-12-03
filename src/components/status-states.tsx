"use client";

import { RefreshIcon } from "./icons";

export function TerminalErrorState({
  title = "Study Feed Error",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-lg border border-[#ef4444]/40 bg-[#0b0f16] px-6 py-12 text-center"
    >
      <svg viewBox="0 0 160 88" fill="none" aria-hidden="true" className="mb-4 h-22 w-40">
        <rect x="6" y="8" width="148" height="72" rx="8" fill="#06080c" stroke="#1d2636" strokeWidth="1.5" />
        <line x1="20" y1="24" x2="140" y2="24" stroke="#1d2636" strokeWidth="1" />
        <circle cx="24" cy="16" r="2.5" fill="#ef4444" />
        <circle cx="34" cy="16" r="2.5" fill="#f97316" />
        <circle cx="44" cy="16" r="2.5" fill="#0052FF" />
        <path
          d="M22 52H48L58 34L70 64L80 46L90 54H138"
          stroke="#ef4444"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <h2 className="font-mono text-sm font-semibold uppercase tracking-wider text-[#fca5a5]">
        {title}
      </h2>
      <p className="mt-1.5 max-w-md font-mono text-xs text-[#a1adbf]">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded border border-[#2b374d] bg-[#111824] px-4 py-2 font-mono text-xs font-semibold text-[#f4f5f7] transition-colors hover:border-[#f97316] hover:text-[#f97316]"
        >
          <RefreshIcon className="h-3.5 w-3.5" />
          <span>Retry Request</span>
        </button>
      )}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading Corvo Flash view">
      <div className="h-11 animate-pulse rounded-md border border-[#1d2636] bg-[#0b0f16]" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-md border border-[#1d2636] bg-[#0b0f16]"
          />
        ))}
      </div>
      <div className="h-80 animate-pulse rounded-md border border-[#1d2636] bg-[#0b0f16]" />
    </div>
  );
}
