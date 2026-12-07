import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { getFlashSafetyStatus } from "@/lib/flash-service";
import { todaysCountedSpendUsd } from "@/lib/fills-store";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const safety = getFlashSafetyStatus();
    const dailySpendUsd = todaysCountedSpendUsd();

    return NextResponse.json({
      ...safety,
      dailySpendUsd: Number(dailySpendUsd.toFixed(2)),
    });
  });
}
