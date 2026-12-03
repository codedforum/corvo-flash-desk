import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { searchParamsToObject, withApiGuard } from "@/lib/api-handler";
import { getPoolRecentTrades, listGateCandidates } from "@/lib/gate-service";
import { SolanaBase58Schema } from "@/lib/study-schemas";

export const dynamic = "force-dynamic";

const CandidatesQuerySchema = z.object({
  pool: SolanaBase58Schema.optional(),
});

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = searchParamsToObject(request.nextUrl);
    const parsed = CandidatesQuerySchema.parse({
      pool: raw.pool && raw.pool.trim() ? raw.pool.trim() : undefined,
    });

    if (parsed.pool) {
      const trades = await getPoolRecentTrades(parsed.pool);
      return NextResponse.json(trades);
    }

    const candidates = await listGateCandidates();
    return NextResponse.json(candidates);
  });
}
