import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withApiGuard } from "@/lib/api-handler";
import { cancelFlashOrder, getFlashOrderDetail } from "@/lib/flash-service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const orderId = request.nextUrl.searchParams.get("orderId")?.trim() || "";
    const funder = request.nextUrl.searchParams.get("funder")?.trim() || "";
    if (!orderId || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(funder)) {
      return NextResponse.json(
        { error: "Valid orderId and funder address required." },
        { status: 400 }
      );
    }
    const detail = await getFlashOrderDetail(orderId, funder);
    if (!detail.ok) {
      return NextResponse.json({ error: detail.error }, { status: detail.status || 400 });
    }
    return NextResponse.json({ ok: true, order: detail.data });
  });
}

const CancelSchema = z.object({
  orderId: z.string().min(8).max(80),
  cancelMessage: z.string().min(4),
  userSignature: z.string().min(16),
});

export async function POST(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = await request.json().catch(() => ({}));
    const parsed = CancelSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid cancel request" }, { status: 400 });
    }
    const res = await cancelFlashOrder(
      parsed.data.orderId,
      parsed.data.cancelMessage,
      parsed.data.userSignature
    );
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status || 400 });
    }
    return NextResponse.json({ ok: true, result: res.data });
  });
}
