import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { getAutopsyDetail } from "@/lib/autopsy-service";
import { getCardBackdropDataUri } from "@/lib/card-backdrop";
import { SolanaBase58Schema } from "@/lib/study-schemas";
import { getStudyIndexForAutopsy } from "@/lib/study-service";

export const dynamic = "force-dynamic";

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function fmtUsd(v: number): string {
  if (!Number.isFinite(v)) return "--";
  if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (Math.abs(v) >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  if (Math.abs(v) < 1 && v > 0) return `$${v.toFixed(6)}`;
  return `$${v.toFixed(2)}`;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  return withApiGuard(request, async () => {
    const { slug } = await context.params;
    const rawId = slug.endsWith(".svg") ? slug.slice(0, -4) : slug;
    const validAddr = SolanaBase58Schema.parse(rawId);

    const study = getStudyIndexForAutopsy();
    const matched = study.tokensWithData.find(
      (t) => t.token === validAddr || t.pool === validAddr
    );
    if (!matched) {
      return NextResponse.json(
        { error: "NOT_FOUND", message: "Token or pool not found" },
        { status: 404 }
      );
    }

    const { data } = await getAutopsyDetail(matched.pool, false);
    const backdropUri = getCardBackdropDataUri();
    const candles = data.timelineCandles;

    const chartLeft = 66;
    const chartTop = 278;
    const chartW = 828;
    const chartH = 152;
    let sparkPath = `M ${chartLeft} ${chartTop + chartH * 0.65} L ${chartLeft + chartW} ${chartTop + chartH * 0.65}`;
    let areaPath = "";
    let endX = chartLeft + chartW;
    let endY = chartTop + chartH * 0.65;

    if (candles.length >= 2) {
      const highs = candles.map((c) => c.high);
      const lows = candles.map((c) => c.low);
      const maxP = Math.max(...highs, 1e-12);
      const minP = Math.min(...lows);
      const span = Math.max(maxP - minP, maxP * 0.05, 1e-12);

      const pts = candles.map((c, idx) => {
        const x = chartLeft + (idx / (candles.length - 1)) * chartW;
        const y = chartTop + 14 + (1 - (c.close - minP) / span) * (chartH - 28);
        return { x, y };
      });
      sparkPath = pts
        .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(" ");
      areaPath = `${sparkPath} L${pts[pts.length - 1].x.toFixed(1)} ${chartTop + chartH} L${pts[0].x.toFixed(1)} ${chartTop + chartH} Z`;
      endX = pts[pts.length - 1].x;
      endY = pts[pts.length - 1].y;
    }

    const statusColor =
      data.token.deadStatus === "DRAINED"
        ? "#ef4444"
        : data.token.deadStatus === "COLLAPSED"
        ? "#f97316"
        : data.token.deadStatus === "THIN"
        ? "#f59e0b"
        : "#22c55e";

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
  <defs>
    <linearGradient id="glassPanel" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b0f16" stop-opacity="0.68" />
      <stop offset="100%" stop-color="#06080c" stop-opacity="0.80" />
    </linearGradient>
    <linearGradient id="rimStroke" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f97316" stop-opacity="0.72" />
      <stop offset="50%" stop-color="#2b374d" stop-opacity="0.6" />
      <stop offset="100%" stop-color="#0052FF" stop-opacity="0.72" />
    </linearGradient>
    <linearGradient id="curveArea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${statusColor}" stop-opacity="0.34" />
      <stop offset="100%" stop-color="${statusColor}" stop-opacity="0.02" />
    </linearGradient>
    <filter id="softGlow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="3.5" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  </defs>
  <rect width="960" height="540" fill="#06080c" />
  ${backdropUri ? `<image href="${backdropUri}" x="0" y="0" width="960" height="540" preserveAspectRatio="xMidYMid slice" opacity="0.98" />` : ""}
  <rect x="48" y="38" width="864" height="464" rx="16" fill="url(#glassPanel)" stroke="url(#rimStroke)" stroke-width="1.8" />
  <rect x="54" y="44" width="852" height="452" rx="12" fill="none" stroke="#1d2636" stroke-opacity="0.7" stroke-width="1" />

  <text x="66" y="72" fill="#f97316" font-family="ui-monospace,SFMono-Regular,monospace" font-size="12" font-weight="700" letter-spacing="1.4">CORVO FLASH / 30S AUTOPSY / COHORT ${escapeXml(data.token.cohort)}</text>
  <rect x="706" y="52" width="188" height="28" rx="6" fill="#06080c" fill-opacity="0.85" stroke="#0052FF" stroke-opacity="0.7" />
  <text x="800" y="70" text-anchor="middle" fill="#93c5fd" font-family="ui-monospace,SFMono-Regular,monospace" font-size="11" font-weight="700">Data by CoinGecko API</text>

  <text x="66" y="118" fill="#f4f5f7" font-family="ui-sans-serif,system-ui,sans-serif" font-size="36" font-weight="800">${escapeXml(data.token.symbol)}</text>
  <rect x="${66 + Math.min(260, Math.max(90, data.token.symbol.length * 24 + 26))}" y="92" width="118" height="28" rx="6" fill="${statusColor}" fill-opacity="0.16" stroke="${statusColor}" stroke-opacity="0.75" />
  <text x="${66 + Math.min(260, Math.max(90, data.token.symbol.length * 24 + 26)) + 59}" y="110" text-anchor="middle" fill="${statusColor}" font-family="ui-monospace,SFMono-Regular,monospace" font-size="12" font-weight="700">${escapeXml(data.token.deadStatus)}</text>

  <text x="66" y="146" fill="#a1adbf" font-family="ui-monospace,SFMono-Regular,monospace" font-size="12">Pool ${escapeXml(data.token.pool)} | Top 1 Share ${(data.token.top1Share * 100).toFixed(0)}% | Top 5 Share ${(data.token.top5Share * 100).toFixed(0)}%</text>

  <g font-family="ui-monospace,SFMono-Regular,monospace">
    <rect x="66" y="168" width="196" height="86" rx="8" fill="#06080c" fill-opacity="0.86" stroke="#1d2636" />
    <text x="82" y="192" fill="#7c899e" font-size="10">LIQUIDITY PEAK (EST)</text>
    <text x="82" y="226" fill="#f97316" font-size="22" font-weight="700">${escapeXml(fmtUsd(data.vitals.liquidityPeakEstUsd))}</text>

    <rect x="276" y="168" width="196" height="86" rx="8" fill="#06080c" fill-opacity="0.86" stroke="#1d2636" />
    <text x="292" y="192" fill="#7c899e" font-size="10">CURRENT RESERVE</text>
    <text x="292" y="226" fill="#ef4444" font-size="22" font-weight="700">${escapeXml(fmtUsd(data.vitals.currentReserveUsd))}</text>

    <rect x="486" y="168" width="196" height="86" rx="8" fill="#06080c" fill-opacity="0.86" stroke="#1d2636" />
    <text x="502" y="192" fill="#7c899e" font-size="10">FIRST EXIT VOLUME</text>
    <text x="502" y="226" fill="#f4f5f7" font-size="20" font-weight="700">${escapeXml(data.firstExit ? fmtUsd(data.firstExit.volumeUsd) : "--")}</text>

    <rect x="696" y="168" width="198" height="86" rx="8" fill="#06080c" fill-opacity="0.86" stroke="#1d2636" />
    <text x="712" y="192" fill="#7c899e" font-size="10">WHO LEFT FIRST</text>
    <text x="712" y="226" fill="#22c55e" font-size="18" font-weight="700">${escapeXml(data.whoLeftFirst[0] ? data.whoLeftFirst[0].address.slice(0, 10) + "..." : "--")}</text>
  </g>

  <rect x="66" y="274" width="828" height="162" rx="8" fill="#06080c" fill-opacity="0.86" stroke="#1d2636" />
  <line x1="66" y1="328" x2="894" y2="328" stroke="#1d2636" stroke-dasharray="4 4" />
  <line x1="66" y1="382" x2="894" y2="382" stroke="#1d2636" stroke-dasharray="4 4" />
  ${areaPath ? `<path d="${areaPath}" fill="url(#curveArea)" />` : ""}
  <path d="${sparkPath}" fill="none" stroke="${statusColor}" stroke-width="2.6" filter="url(#softGlow)" />
  <circle cx="${endX.toFixed(1)}" cy="${endY.toFixed(1)}" r="5" fill="#f97316" stroke="#06080c" stroke-width="2" />

  <text x="66" y="474" fill="#a1adbf" font-family="ui-monospace,SFMono-Regular,monospace" font-size="12">${escapeXml(data.vitals.causeLabel)}</text>
  <text x="894" y="474" text-anchor="end" fill="#7c899e" font-family="ui-monospace,SFMono-Regular,monospace" font-size="12">corvoflash.xyz | Data by CoinGecko API</text>
</svg>`;

    return new NextResponse(svg, {
      status: 200,
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "public, max-age=300",
      },
    });
  });
}
