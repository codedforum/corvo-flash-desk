import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { getFlashSafetyStatus } from "@/lib/flash-service";
import { listAllPersistedOrders } from "@/lib/fills-store";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const safety = getFlashSafetyStatus();
    const orders = listAllPersistedOrders(200);
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const dailySpendUsd = orders
      .filter((o) => o.createdAt.startsWith(todayPrefix) && o.venue !== "paper")
      .reduce((sum, o) => sum + (Number.isFinite(o.sizeUsd) ? o.sizeUsd : 0), 0);

    return NextResponse.json({
      ...safety,
      dailySpendUsd: Number(dailySpendUsd.toFixed(2)),
    });
  });
}
