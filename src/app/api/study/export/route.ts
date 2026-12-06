import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { getStudyOverview } from "@/lib/study-service";

export const dynamic = "force-dynamic";

function csvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const format = request.nextUrl.searchParams.get("format") === "json" ? "json" : "csv";
    const overview = getStudyOverview();

    if (format === "json") {
      return NextResponse.json({
        generated: overview.generated,
        attribution: overview.attribution,
        headline: overview.headline,
        counts: overview.counts,
        concentration: overview.concentration,
        cohorts: overview.cohorts,
        analytics: overview.analytics,
        tokens: overview.tokensWithData,
      });
    }

    const header = [
      "cohort",
      "symbol",
      "token_mint",
      "pool_address",
      "created_utc",
      "tracked_clean_traders",
      "clean_winners",
      "flagged_bots",
      "clean_profit_usd",
      "top1_share_pct",
      "top5_share_pct",
      "top10_share_pct",
    ];

    const lines = [
      header.join(","),
      ...overview.tokensWithData.map((t) =>
        [
          csvCell(t.cohort ?? "C"),
          csvCell(t.symbol),
          csvCell(t.token),
          csvCell(t.pool),
          csvCell(t.created),
          csvCell(t.tracked),
          csvCell(t.winners),
          csvCell(t.flaggedRows),
          csvCell(t.totalProfit.toFixed(2)),
          csvCell((t.top1Share * 100).toFixed(2)),
          csvCell((t.top5Share * 100).toFixed(2)),
          csvCell((t.top10Share * 100).toFixed(2)),
        ].join(",")
      ),
    ];

    return new NextResponse(lines.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="corvoflash-study-tokens.csv"',
        "Cache-Control": "private, no-store",
      },
    });
  });
}
