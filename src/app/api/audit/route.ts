import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { searchParamsToObject, withApiGuard } from "@/lib/api-handler";
import { auditWallet } from "@/lib/audit-service";

export const dynamic = "force-dynamic";

const AuditQuerySchema = z.object({
  wallet: z
    .string()
    .trim()
    .regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "Enter a Solana wallet address"),
  limit: z.coerce.number().int().min(1).max(25).optional().default(12),
});

export async function GET(request: NextRequest) {
  return withApiGuard(request, async (rateHeaders) => {
    const parsed = AuditQuerySchema.parse(searchParamsToObject(request.nextUrl));
    const result = await auditWallet(parsed.wallet, parsed.limit);
    return NextResponse.json(result, {
      headers: { ...rateHeaders, "Cache-Control": "private, max-age=60" },
    });
  });
}
