import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withApiGuard } from "@/lib/api-handler";
import {
  buildRevokeDelegationTx,
  FLASH_SVM_DELEGATE,
  listFlashDelegations,
} from "@/lib/flash-service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const owner = request.nextUrl.searchParams.get("owner")?.trim() || "";
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(owner)) {
      return NextResponse.json({ error: "Valid Solana owner address is required." }, { status: 400 });
    }
    const delegations = await listFlashDelegations(owner);
    return NextResponse.json({
      owner,
      delegate: FLASH_SVM_DELEGATE,
      delegations,
    });
  });
}

const RevokeBodySchema = z.object({
  owner: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  tokenAccount: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  programId: z.string().optional(),
});

export async function POST(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = await request.json().catch(() => ({}));
    const parsed = RevokeBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid revoke request" }, { status: 400 });
    }
    const tx = await buildRevokeDelegationTx(parsed.data);
    return NextResponse.json({ ok: true, ...tx });
  });
}
