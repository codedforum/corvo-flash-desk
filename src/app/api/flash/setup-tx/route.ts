import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withApiGuard } from "@/lib/api-handler";
import { buildExactFlashSetupTx } from "@/lib/flash-service";

export const dynamic = "force-dynamic";

const SetupBodySchema = z.object({
  funder: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  orderMessage: z.string().min(8),
  delegateIx: z
    .object({
      programId: z.string(),
      accounts: z.array(
        z.object({
          pubkey: z.string(),
          isSigner: z.boolean().optional(),
          isWritable: z.boolean().optional(),
        })
      ),
      data: z.string(),
    })
    .nullable()
    .optional(),
  ataSetupIxs: z
    .array(
      z.object({
        programId: z.string(),
        accounts: z.array(
          z.object({
            pubkey: z.string(),
            isSigner: z.boolean().optional(),
            isWritable: z.boolean().optional(),
          })
        ),
        data: z.string(),
      })
    )
    .optional(),
});

export async function POST(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = await request.json().catch(() => ({}));
    const parsed = SetupBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid setup transaction request" },
        { status: 400 }
      );
    }

    try {
      const result = await buildExactFlashSetupTx(parsed.data);
      return NextResponse.json({ ok: true, ...result });
    } catch (err) {
      // Only the guard messages written in flash-service reach the client; anything else is logged.
      const raw = err instanceof Error ? err.message : "";
      const isGuardMessage = /^(Order message|Setup contains|Delegation )/.test(raw);
      if (!isGuardMessage) console.error("[setup-tx]", err);
      const msg = isGuardMessage ? raw : "Could not build setup transaction";
      return NextResponse.json({ ok: false, error: msg }, { status: 422 });
    }
  });
}
