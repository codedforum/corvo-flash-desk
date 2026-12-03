import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { searchParamsToObject, withApiGuard } from "@/lib/api-handler";
import { savePersistedFill } from "@/lib/fills-store";
import { gradePoolFill } from "@/lib/gate-service";

export const dynamic = "force-dynamic";

const GradeQuerySchema = z.object({
  pool: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{1,128}$/, "Invalid pool identifier"),
  sig: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{1,128}$/, "Invalid transaction signature"),
  paid: z.coerce.number().finite().min(0).optional().default(0),
});

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = searchParamsToObject(request.nextUrl);
    if (!raw.pool?.trim() || !raw.sig?.trim()) {
      return NextResponse.json({ error: "pool and sig required" }, { status: 400 });
    }
    const parsed = GradeQuerySchema.parse(raw);
    const result = await gradePoolFill({
      pool: parsed.pool,
      sig: parsed.sig,
      paid: parsed.paid,
    });

    if (!result.found) {
      return NextResponse.json(
        {
          error: "trade not found in pool feed",
          pool: parsed.pool,
          sig: parsed.sig,
        },
        { status: 404 }
      );
    }

    const fillObj = (result.fill ?? {}) as Record<string, unknown>;
    const gradedObj = (result.graded ?? {}) as {
      ok?: boolean;
      grade?: string;
      bps?: number;
      reference?: number;
      source?: string;
      peerTrades?: number;
    };
    const paidRaw =
      parsed.paid && parsed.paid > 0
        ? parsed.paid
        : Number(
            fillObj.kind === "sell"
              ? fillObj.price_from_in_usd ?? fillObj.price_to_in_usd ?? fillObj.price_usd ?? 0
              : fillObj.price_to_in_usd ?? fillObj.price_from_in_usd ?? fillObj.price_usd ?? 0
          );

    const recentFills = savePersistedFill({
      id: `${parsed.pool}:${parsed.sig}`,
      pool: parsed.pool,
      sig: parsed.sig,
      symbol: result.symbol ?? null,
      kind: typeof fillObj.kind === "string" ? fillObj.kind : null,
      paidPriceUsd: Number.isFinite(paidRaw) && paidRaw > 0 ? paidRaw : null,
      referencePriceUsd:
        typeof gradedObj.reference === "number" && Number.isFinite(gradedObj.reference)
          ? gradedObj.reference
          : null,
      referenceSource: String(gradedObj.source ?? "unknown"),
      peerTrades: Number(gradedObj.peerTrades ?? 0),
      bps: typeof gradedObj.bps === "number" && Number.isFinite(gradedObj.bps) ? gradedObj.bps : null,
      grade: typeof gradedObj.grade === "string" ? gradedObj.grade : null,
      txUrl: result.txUrl ?? "",
      gradedAt: result.fetchedAt,
      volumeUsd: Number.isFinite(Number(fillObj.volume_in_usd))
        ? Number(fillObj.volume_in_usd)
        : null,
    });

    return NextResponse.json({
      ...result,
      recentFills: recentFills.slice(0, 12),
    });
  });
}
