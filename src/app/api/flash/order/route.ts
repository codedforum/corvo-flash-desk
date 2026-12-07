import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withApiGuard } from "@/lib/api-handler";
import {
  getFlashSafetyStatus,
  listFlashOrders,
  submitFlashOrder,
  verifySwapSignature,
} from "@/lib/flash-service";
import { listPersistedOrders, savePersistedOrder, todaysCountedSpendUsd } from "@/lib/fills-store";

export const dynamic = "force-dynamic";

const SubmitBodySchema = z.object({
  venue: z.enum(["definitive-flash", "jupiter", "paper"]).optional().default("definitive-flash"),
  quoteId: z.string().optional().default(""),
  targetAsset: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  contraAsset: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  symbol: z.string().min(1).max(32).optional().default("TOKEN"),
  side: z.enum(["buy", "sell"]).optional().default("buy"),
  qtyUi: z.string().optional(),
  qtyAtomic: z.string().regex(/^\d{1,20}$/),
  orderType: z.enum(["market", "limit"]).optional().default("market"),
  funderAddress: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  userSignature: z.string().optional().default(""),
  txSignature: z.string().optional().default(""),
  svmNonce: z.string().optional(),
  svmDeadline: z.union([z.string(), z.number()]).optional(),
  limitNotionalPrice: z.string().optional(),
  maxSlippageBps: z.coerce.number().int().min(10).max(2500).optional().default(150),
  sizeUsd: z.coerce.number().nonnegative().max(100_000),
  quotedOutUi: z.string().optional(),
});

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const wallet = request.nextUrl.searchParams.get("wallet")?.trim() || undefined;
    const localOrders = listPersistedOrders(wallet, 40);

    let flashOrders: Array<Record<string, unknown>> = [];
    if (wallet && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) {
      const remote = await listFlashOrders(wallet);
      if (remote.ok && Array.isArray(remote.data?.orders)) {
        flashOrders = remote.data.orders;
      }
    }

    return NextResponse.json({
      orders: localOrders,
      flashOrders,
      safety: getFlashSafetyStatus(),
    });
  });
}

export async function POST(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = await request.json().catch(() => ({}));
    const parsed = SubmitBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Invalid order submission", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const safety = getFlashSafetyStatus();

    if (input.venue !== "paper") {
      if (safety.killSwitch) {
        return NextResponse.json(
          { ok: false, error: "Trading kill switch is active." },
          { status: 423 }
        );
      }
      if (input.sizeUsd > safety.maxTradeUsd) {
        return NextResponse.json(
          { ok: false, error: `Size $${input.sizeUsd} exceeds per-trade cap ($${safety.maxTradeUsd}).` },
          { status: 400 }
        );
      }
      const todaySpend = todaysCountedSpendUsd();
      if (input.venue === "definitive-flash" && todaySpend + input.sizeUsd > safety.dailyCapUsd) {
        return NextResponse.json(
          { ok: false, error: `Daily cap ($${safety.dailyCapUsd}) reached.` },
          { status: 400 }
        );
      }
    }

    let jupiterStatus: string | null = null;
    if (input.venue === "jupiter") {
      // A Jupiter receipt is only a claim until the chain shows the funder signed it.
      if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(input.txSignature)) {
        return NextResponse.json(
          { ok: false, error: "A Jupiter receipt needs the broadcast transaction signature." },
          { status: 400 }
        );
      }
      const verdict = await verifySwapSignature(input.txSignature, input.funderAddress);
      if (verdict === "not_signer") {
        return NextResponse.json(
          { ok: false, error: "That transaction was not signed by this wallet." },
          { status: 400 }
        );
      }
      jupiterStatus =
        verdict === "confirmed" ? "CONFIRMED" : verdict === "failed_onchain" ? "FAILED_ONCHAIN" : "UNVERIFIED";
    }

    if (input.venue === "jupiter" || input.venue === "paper") {
      const record = {
        id: `${input.venue}-${Date.now()}`,
        venue: input.venue,
        orderType: input.orderType,
        side: input.side,
        token: input.targetAsset,
        symbol: input.symbol,
        wallet: input.funderAddress,
        sizeUsd: input.sizeUsd,
        maxSlippageBps: input.maxSlippageBps,
        orderId: null,
        signature: input.txSignature || null,
        status: input.venue === "paper" ? "PAPER_SIMULATED" : jupiterStatus ?? "UNVERIFIED",
        quotedOutUi: input.quotedOutUi ?? null,
        feeBps: 0,
        createdAt: new Date().toISOString(),
      };
      const orders = savePersistedOrder(record);
      return NextResponse.json({ ok: true, order: record, orders });
    }

    if (!input.quoteId || !input.userSignature) {
      return NextResponse.json(
        { ok: false, error: "Flash order requires quoteId and userSignature." },
        { status: 400 }
      );
    }

    const qtyUi =
      input.qtyUi && Number(input.qtyUi) > 0
        ? input.qtyUi
        : (Number(input.qtyAtomic) / 1_000_000_000).toFixed(6);

    const res = await submitFlashOrder({
      quoteId: input.quoteId,
      targetAsset: input.targetAsset,
      contraAsset: input.contraAsset,
      side: input.side,
      qtyUi,
      orderType: input.orderType,
      funderAddress: input.funderAddress,
      userSignature: input.userSignature,
      svmNonce: input.svmNonce,
      svmDeadline: input.svmDeadline,
      limitNotionalPrice: input.limitNotionalPrice,
      maxSlippageBps: input.maxSlippageBps,
    });

    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status || 400 });
    }

    const orderId = String(res.data?.orderId || "");
    const record = {
      id: orderId || `flash-${Date.now()}`,
      venue: "definitive-flash" as const,
      orderType: input.orderType,
      side: input.side,
      token: input.targetAsset,
      symbol: input.symbol,
      wallet: input.funderAddress,
      sizeUsd: input.sizeUsd,
      maxSlippageBps: input.maxSlippageBps,
      orderId: orderId || null,
      signature: typeof res.data?.txHash === "string" ? res.data.txHash : null,
      status: String(res.data?.status || "SUBMITTED"),
      quotedOutUi: input.quotedOutUi ?? null,
      feeBps: safety.feeBps,
      createdAt: new Date().toISOString(),
    };
    const orders = savePersistedOrder(record);

    return NextResponse.json({
      ok: true,
      orderId,
      order: record,
      orders,
      raw: res.data,
    });
  });
}
