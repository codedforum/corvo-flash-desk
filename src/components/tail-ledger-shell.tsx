"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { SVGProps } from "react";
import { CloseIcon, CommandIcon, MenuIcon, SearchIcon } from "./icons";

function CorvoFlashLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" {...props}>
      <rect x="2" y="2" width="24" height="24" rx="5" fill="#0b0f16" stroke="#1d2636" strokeWidth="1.5" />
      <path d="M7 9H21" stroke="#f97316" strokeWidth="2" strokeLinecap="round" />
      <path d="M7 14H16" stroke="#0052FF" strokeWidth="2" strokeLinecap="round" />
      <path d="M7 19H12" stroke="#22c55e" strokeWidth="2" strokeLinecap="round" />
      <circle cx="19.5" cy="18.5" r="2.5" fill="#f97316" />
    </svg>
  );
}

const NAV_ITEMS = [
  {
    href: "/",
    label: "Overview",
    shortLabel: "Overview",
    group: "Desk",
    hint: "Live CoinGecko screener, pre-trade gate demo, and proof fills",
    exact: true,
  },
  {
    href: "/trade",
    label: "Trade Desk",
    shortLabel: "Trade",
    group: "Execution",
    hint: "CoinGecko OHLCV, 7-rule gate, Jupiter and Flash quotes, paper mode",
    exact: false,
  },
  {
    href: "/audit",
    label: "Audit & Grade",
    shortLabel: "Audit",
    group: "Proof",
    hint: "Wallet fill audit, 1s single-fill grader, and cohort rank",
    exact: false,
  },
  {
    href: "/study",
    label: "Launch Lab",
    shortLabel: "Lab",
    group: "Research",
    hint: "Live Solana cohort matrix, survival analytics, and 30s pool autopsies",
    exact: false,
  },
] as const;

const CMD_ITEMS = [
  ...NAV_ITEMS,
  {
    href: "/methodology",
    label: "Methodology",
    shortLabel: "Rules",
    group: "Specs",
    hint: "Gate thresholds, reference price math, and bot filter limits",
    exact: false,
  },
] as const;

export function TailLedgerShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdInput, setCmdInput] = useState("");

  useEffect(() => {
    setMobileOpen(false);
    setCmdOpen(false);
  }, [pathname]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === "/" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        setCmdOpen(true);
      } else if (e.key === "Escape") {
        setCmdOpen(false);
        setMobileOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const trimmedCmd = cmdInput.trim();
  const looksLikeSolanaAddr = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmedCmd);

  const filteredNav = useMemo(() => {
    if (!trimmedCmd) return CMD_ITEMS;
    const q = trimmedCmd.toLowerCase();
    return CMD_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [trimmedCmd]);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden flex flex-col bg-[#06080c] text-[#f4f5f7]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-[#f97316] focus:px-3 focus:py-2 focus:text-xs focus:font-bold focus:text-[#06080c]"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 border-b border-[#1d2636] bg-[#06080c]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 lg:gap-3 min-[1400px]:gap-4">
            <Link
              href="/"
              className="flex shrink-0 items-center gap-2 rounded px-1 py-1 text-sm font-semibold tracking-tight transition-colors hover:text-[#f97316]"
            >
              <CorvoFlashLogo className="h-6 w-6 shrink-0 sm:h-7 sm:w-7" />
              <div className="flex flex-col leading-none whitespace-nowrap">
                <span className="font-mono text-xs font-bold tracking-wider uppercase sm:text-sm">
                  CORVO <span className="text-[#f97316]">FLASH</span>
                </span>
                <span className="hidden min-[1400px]:block mt-0.5 font-mono text-[10px] tracking-wide text-[#7c899e]">
                  SOLANA EXECUTION DESK
                </span>
              </div>
            </Link>

            <nav aria-label="Primary terminal navigation" className="hidden lg:flex min-w-0 items-center gap-1 rounded-md border border-[#1d2636] bg-[#0b0f16] p-1">
              {NAV_ITEMS.map((item) => {
                const isActive = item.exact
                  ? pathname === item.href
                  : pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={`relative rounded px-2.5 py-1.5 font-mono text-xs font-medium whitespace-nowrap transition-colors ${
                      isActive
                        ? "text-[#06080c] font-bold"
                        : "text-[#a1adbf] hover:text-[#f4f5f7]"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="active-nav-pill"
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded bg-[#f97316]"
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Open quick jump command menu"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-md border border-[#1d2636] bg-[#0b0f16] px-2.5 py-1.5 font-mono text-xs text-[#a1adbf] transition-colors hover:border-[#f97316] hover:text-[#f4f5f7]"
            >
              <CommandIcon className="h-4 w-4 text-[#f97316]" />
              <span className="hidden sm:inline">Jump</span>
              <kbd className="hidden min-[1400px]:inline rounded border border-[#2b374d] bg-[#06080c] px-1.5 py-0.5 text-[10px] text-[#7c899e]">
                Cmd+K
              </kbd>
            </button>

            <Link
              href="/methodology"
              className="hidden xl:inline-flex min-h-[40px] items-center gap-2 rounded-md border border-[#1d2636] bg-[#0b0f16] px-3 py-1.5 font-mono text-[11px] text-[#a1adbf] transition-colors hover:border-[#0052FF]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
              <span>Data by CoinGecko API</span>
            </Link>

            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-drawer"
              aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
              className="inline-flex lg:hidden min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#1d2636] bg-[#0b0f16] text-[#f4f5f7] transition-colors hover:border-[#f97316]"
            >
              {mobileOpen ? <CloseIcon className="h-5 w-5" /> : <MenuIcon className="h-5 w-5" />}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {mobileOpen && (
            <motion.div
              id="mobile-nav-drawer"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="overflow-hidden border-t border-[#1d2636] bg-[#0b0f16] lg:hidden"
            >
              <nav aria-label="Mobile navigation" className="mx-auto max-w-[1440px] grid grid-cols-1 gap-1.5 px-3 py-3 sm:grid-cols-2 sm:px-6">
                {CMD_ITEMS.map((item) => {
                  const isActive = item.exact
                    ? pathname === item.href
                    : pathname.startsWith(item.href);

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={isActive ? "page" : undefined}
                      className={`flex min-h-[44px] items-center justify-between rounded-md border px-3 py-2 transition-colors ${
                        isActive
                          ? "border-[#f97316]/60 bg-[#f97316]/15 text-[#fb923c]"
                          : "border-[#1d2636] bg-[#06080c] text-[#f4f5f7] hover:border-[#2b374d]"
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-mono text-xs font-bold">{item.label}</div>
                        <div className="text-[11px] leading-snug text-[#7c899e]">{item.hint}</div>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] uppercase text-[#7c899e]">
                        {item.group}
                      </span>
                    </Link>
                  );
                })}
              </nav>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <AnimatePresence>
        {cmdOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setCmdOpen(false)}
            className="fixed inset-0 z-50 flex items-start justify-center bg-[#06080c]/80 px-4 pt-20 backdrop-blur-sm"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Quick terminal navigation"
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg overflow-hidden rounded-lg border border-[#2b374d] bg-[#0b0f16] shadow-2xl"
            >
              <div className="flex items-center gap-2 border-b border-[#1d2636] px-3.5 py-3">
                <SearchIcon className="h-4 w-4 text-[#f97316]" />
                <input
                  type="text"
                  autoFocus
                  value={cmdInput}
                  onChange={(e) => setCmdInput(e.target.value)}
                  placeholder="Search routes or paste Solana token / wallet address..."
                  className="w-full bg-transparent font-mono text-xs text-[#f4f5f7] placeholder:text-[#7c899e] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setCmdOpen(false)}
                  aria-label="Close quick jump"
                  className="min-h-[32px] rounded border border-[#1d2636] px-2 py-0.5 font-mono text-[10px] text-[#7c899e] hover:text-[#f4f5f7]"
                >
                  ESC
                </button>
              </div>

              <div className="max-h-80 overflow-y-auto p-2 space-y-1">
                {looksLikeSolanaAddr && (
                  <div className="mb-2 space-y-1 border-b border-[#1d2636] pb-2">
                    <button
                      type="button"
                      onClick={() => router.push(`/trade?panel=gate&token=${encodeURIComponent(trimmedCmd)}`)}
                      className="flex w-full min-h-[44px] items-center justify-between rounded border border-[#f97316]/50 bg-[#f97316]/10 px-3 py-2 text-left font-mono text-xs text-[#fb923c] hover:bg-[#f97316]/20"
                    >
                      <span>Run Pre-Trade Gate on {trimmedCmd.slice(0, 8)}...</span>
                      <span>/trade</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => router.push(`/audit?wallet=${encodeURIComponent(trimmedCmd)}`)}
                      className="flex w-full min-h-[44px] items-center justify-between rounded border border-[#22c55e]/40 bg-[#22c55e]/10 px-3 py-2 text-left font-mono text-xs text-[#86efac] hover:bg-[#22c55e]/20"
                    >
                      <span>Audit Wallet Fills {trimmedCmd.slice(0, 8)}...</span>
                      <span>/audit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        router.push(`/audit?tab=rank&wallet=${encodeURIComponent(trimmedCmd)}`)
                      }
                      className="flex w-full min-h-[44px] items-center justify-between rounded border border-[#0052FF]/50 bg-[#0052FF]/15 px-3 py-2 text-left font-mono text-xs text-[#93c5fd] hover:bg-[#0052FF]/25"
                    >
                      <span>Rank Solana Wallet {trimmedCmd.slice(0, 8)}...</span>
                      <span>/audit</span>
                    </button>
                  </div>
                )}

                {filteredNav.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="flex min-h-[44px] items-center justify-between rounded border border-transparent px-3 py-2 transition-colors hover:border-[#1d2636] hover:bg-[#06080c]"
                  >
                    <div>
                      <div className="font-mono text-xs font-semibold text-[#f4f5f7]">
                        {item.label}
                      </div>
                      <div className="text-[11px] text-[#7c899e]">{item.hint}</div>
                    </div>
                    <span className="font-mono text-[11px] text-[#f97316]">{item.href}</span>
                  </Link>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div
        aria-hidden="true"
        className="corvo-ambient-aura pointer-events-none fixed inset-x-0 top-0 z-0 h-72"
        style={{
          background:
            "radial-gradient(60% 100% at 50% 0%, rgba(249,115,22,0.09) 0%, rgba(0,82,255,0.06) 45%, transparent 100%)",
        }}
      />

      <main id="main-content" className="relative z-10 mx-auto w-full min-w-0 max-w-[1440px] flex-1 px-3 py-4 pb-20 sm:px-6 sm:py-5 lg:pb-6">
        <motion.div
          key={pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        >
          {children}
        </motion.div>
      </main>

      {/* Mobile Bottom Navigation Rail */}
      <nav
        aria-label="Mobile quick tab bar"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-[#1d2636] bg-[#06080c]/95 backdrop-blur-md lg:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = item.exact
            ? pathname === item.href
            : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={`flex min-h-[50px] flex-col items-center justify-center border-t-2 px-1 font-mono text-[11px] font-semibold transition-colors ${
                isActive
                  ? "border-[#f97316] bg-[#0b0f16] text-[#f97316]"
                  : "border-transparent text-[#a1adbf] hover:text-[#f4f5f7]"
              }`}
            >
              <span>{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>

      <footer className="border-t border-[#1d2636] bg-[#06080c] pb-16 lg:pb-0">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-3 py-4 font-mono text-[11px] text-[#7c899e] sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[#f4f5f7] font-semibold">CORVO FLASH</span>
            <span>Not financial advice. Non-custodial Solana research and execution tool.</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/trade" className="inline-flex min-h-[28px] items-center px-1 hover:text-[#f97316]">
              Trade Desk
            </Link>
            <Link href="/audit" className="inline-flex min-h-[28px] items-center px-1 hover:text-[#f97316]">
              Audit &amp; Grade
            </Link>
            <Link href="/study" className="inline-flex min-h-[28px] items-center px-1 hover:text-[#f97316]">
              Launch Lab
            </Link>
            <Link href="/methodology" className="inline-flex min-h-[28px] items-center px-1 hover:text-[#f97316]">
              Methodology
            </Link>
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[28px] items-center px-1 text-[#f97316] hover:underline"
            >
              Data by CoinGecko API
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
