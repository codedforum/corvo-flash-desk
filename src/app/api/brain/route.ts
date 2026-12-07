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
    const text = await request.text();
    // Facts are forwarded to a paid model, so the prompt size is bounded here.
    if (text.length > 16_000) {
      return NextResponse.json({ error: "PAYLOAD_TOO_LARGE", message: "Facts payload is too large." }, { status: 413 });
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: "VALIDATION_ERROR", message: "Body must be JSON." }, { status: 400 });
    }
    const parsed = BrainBodySchema.parse(raw);
    const brief = await generateDeskBrainBrief(parsed);
    return NextResponse.json(brief);
  });
}
