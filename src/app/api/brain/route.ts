import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withApiGuard } from "@/lib/api-handler";
import { generateDeskBrainBrief } from "@/lib/brain-service";

export const dynamic = "force-dynamic";

const BrainBodySchema = z.object({
  mode: z.enum(["gate", "grade", "autopsy"]),
  subject: z.string().trim().min(1).max(64),
  facts: z.record(z.string(), z.unknown()),
});

export async function POST(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = await request.json();
    const parsed = BrainBodySchema.parse(raw);
    const brief = await generateDeskBrainBrief(parsed);
    return NextResponse.json(brief);
  });
}
