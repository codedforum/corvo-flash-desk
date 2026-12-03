import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { searchParamsToObject, withApiGuard } from "@/lib/api-handler";
import { getCardBackdropDataUri } from "@/lib/card-backdrop";

export const dynamic = "force-dynamic";

const CardQuerySchema = z.object({
  mode: z.enum(["grade", "pnl"]).optional().default("grade"),
  symbol: z.string().trim().max(24).optional().default("TOKEN"),
  bps: z.coerce.number().finite().min(-100000).max(100000).optional().default(0),
  grade: z.string().trim().max(2).optional().default("A"),
  source: z.string().trim().max(40).optional().default("peer_trades_same_second"),
  pnlPct: z.coerce.number().finite().min(-100).max(100000).optional().default(0),
  sizeUsd: z.coerce.number().finite().min(0).max(10_000_000).optional().default(0),
  venue: z.string().trim().max(32).optional().default("definitive-flash"),
});

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = searchParamsToObject(request.nextUrl);
    const parsed = CardQuerySchema.parse(raw);
    const sym = escapeXml(parsed.symbol.slice(0, 18) || "TOKEN");
    const bps = Math.round(parsed.bps);
    const grade = escapeXml((parsed.grade.slice(0, 1) || "A").toUpperCase());
    const sourceLabel =
      parsed.source === "previous_1s_candle"
        ? "previous 1-second candle close"
        : "peer trades in the same second";
    const isPnl = parsed.mode === "pnl";
    const color = isPnl
      ? parsed.pnlPct >= 0
        ? "#22c55e"
        : "#ef4444"
      : bps <= 25
      ? "#22c55e"
      : bps <= 75
      ? "#f97316"
      : bps <= 150
      ? "#f59e0b"
      : "#ef4444";
    const heroStat = isPnl
      ? `${parsed.pnlPct >= 0 ? "+" : ""}${parsed.pnlPct.toFixed(2)}%`
      : `${Math.abs(bps)} bps`;
    const badgeText = isPnl
      ? parsed.sizeUsd > 0
        ? `SIZE $${Math.round(parsed.sizeUsd).toLocaleString("en-US")}`
        : "PNL CARD"
      : `GRADE ${grade}`;
    const headerTitle = isPnl
      ? "CORVO FLASH / POSITION CARD"
      : "CORVO FLASH / EXECUTION GRADE";
    const subLine = isPnl
      ? `Venue: ${escapeXml(parsed.venue)} | Non-custodial Solana Execution`
      : `${bps === 0 ? "At market" : bps > 0 ? "Worse than market" : "Better than market"}. Benchmark: ${escapeXml(sourceLabel)}`;
    const backdropUri = getCardBackdropDataUri();

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
  <defs>
    <linearGradient id="glassCard" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b0f16" stop-opacity="0.68" />
      <stop offset="100%" stop-color="#06080c" stop-opacity="0.80" />
    </linearGradient>
    <linearGradient id="cardRim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f97316" stop-opacity="0.75" />
      <stop offset="50%" stop-color="#2b374d" stop-opacity="0.6" />
      <stop offset="100%" stop-color="#0052FF" stop-opacity="0.75" />
    </linearGradient>
    <filter id="bpsGlow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="4" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  </defs>
  <rect width="960" height="540" fill="#06080c" />
  ${backdropUri ? `<image href="${backdropUri}" x="0" y="0" width="960" height="540" preserveAspectRatio="xMidYMid slice" opacity="0.98" />` : ""}
  <rect x="48" y="38" width="864" height="464" rx="18" fill="url(#glassCard)" stroke="url(#cardRim)" stroke-width="2" />
  <rect x="76" y="76" width="12" height="12" rx="2.5" fill="#f97316" />
  <text x="100" y="87" fill="#a1adbf" font-family="ui-monospace,SFMono-Regular,monospace" font-size="16" font-weight="700" letter-spacing="1.4">${headerTitle}</text>
  <rect x="706" y="64" width="176" height="38" rx="8" fill="#06080c" fill-opacity="0.88" stroke="#0052FF" stroke-width="1.5" />
  <text x="794" y="88" text-anchor="middle" fill="#93c5fd" font-family="ui-monospace,SFMono-Regular,monospace" font-size="15" font-weight="700">${badgeText}</text>

  <text x="76" y="200" fill="#f4f5f7" font-family="ui-sans-serif,system-ui,sans-serif" font-size="68" font-weight="800">${sym}</text>
  <text x="76" y="324" fill="${color}" font-family="ui-monospace,SFMono-Regular,monospace" font-size="94" font-weight="800" filter="url(#bpsGlow)">${heroStat}</text>
  <text x="76" y="388" fill="#a1adbf" font-family="ui-sans-serif,system-ui,sans-serif" font-size="22">${subLine}</text>

  <line x1="76" y1="432" x2="884" y2="432" stroke="#1d2636" stroke-width="1.5" />
  <text x="76" y="470" fill="#f97316" font-family="ui-monospace,SFMono-Regular,monospace" font-size="16" font-weight="700">Data by CoinGecko API</text>
  <text x="884" y="470" text-anchor="end" fill="#7c899e" font-family="ui-monospace,SFMono-Regular,monospace" font-size="16">corvoflash.xyz</text>
</svg>`;

    return new NextResponse(svg, {
      status: 200,
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
      },
    });
  });
}
