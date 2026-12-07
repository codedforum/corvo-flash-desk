import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { listPersistedFills } from "@/lib/fills-store";
import { listProofFills } from "@/lib/proof-fills";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const rawLimit = Number(request.nextUrl.searchParams.get("limit") || "30");
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 30;
    // The overview strip needs the same normalized rows the server render used (gradeHref, side, txUrl).
    if (request.nextUrl.searchParams.get("shape") === "proof") {
      const proof = listProofFills(limit);
      return NextResponse.json({
        count: proof.fills.length,
        total: proof.total,
        fills: proof.fills,
        attribution: "Data by CoinGecko API",
      });
    }
    const fills = listPersistedFills(limit);
    return NextResponse.json({
      count: fills.length,
      fills,
      attribution: "Data by CoinGecko API",
    });
  });
}
