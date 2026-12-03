import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-[#1d2636] bg-[#0b0f16] px-6 py-16 text-center">
      <h1 className="font-mono text-lg font-bold text-[#f97316]">404 / Page Not Found</h1>
      <p className="mt-2 font-mono text-xs text-[#a1adbf]">
        Data by CoinGecko API | Return to Corvo Flash Overview, Trade Desk, Study, Wallet Rank, Autopsy, or Pre-Trade Gate.
      </p>
      <Link
        href="/"
        className="mt-4 rounded border border-[#f97316] bg-[#f97316] px-4 py-1.5 font-mono text-xs font-bold text-[#06080c]"
      >
        Back to Overview
      </Link>
    </div>
  );
}
