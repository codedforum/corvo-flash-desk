import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { searchParamsToObject, withApiGuard } from "@/lib/api-handler";
import { evaluateTokenGate } from "@/lib/gate-service";

export const dynamic = "force-dynamic";

const GateQuerySchema = z.object({
  token: z
    .string()
    .trim()
    .regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "Enter a valid Solana token mint address"),
  size: z.coerce.number().finite().min(0).max(10_000_000).optional().default(0),
  refresh: z.enum(["true", "false"]).optional().default("false"),
});

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = searchParamsToObject(request.nextUrl);
    if (!raw.token || !raw.token.trim()) {
      return NextResponse.json({ error: "token required" }, { status: 400 });
    }
    const parsed = GateQuerySchema.parse(raw);
    const result = await evaluateTokenGate(
      parsed.token,
      parsed.size,
      parsed.refresh === "true"
    );

    if (!result.found) {
      return NextResponse.json(
        { error: "token not found on Solana", token: parsed.token },
        { status: 404 }
      );
    }

    return NextResponse.json(result);
  });
}
