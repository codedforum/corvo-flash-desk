import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import {
  getStudyEngineTelemetry,
  triggerRemoteEngineCycle,
} from "@/lib/study-sync";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const force = request.nextUrl.searchParams.get("refresh") === "1";
    const telemetry = await getStudyEngineTelemetry(force);
    return NextResponse.json(telemetry);
  });
}

// The refresh button is public, so one engine cycle per window is shared by every visitor.
const TRIGGER_COOLDOWN_MS = 10 * 60_000;
const engineTriggerState = globalThis as unknown as { __cfEngineLastTrigger?: number };

export async function POST(request: NextRequest) {
  return withApiGuard(request, async () => {
    const now = Date.now();
    const last = engineTriggerState.__cfEngineLastTrigger ?? 0;
    let triggered = false;
    if (now - last >= TRIGGER_COOLDOWN_MS) {
      engineTriggerState.__cfEngineLastTrigger = now;
      triggered = await triggerRemoteEngineCycle();
    }
    const telemetry = await getStudyEngineTelemetry(true);
    return NextResponse.json({
      ...telemetry,
      triggered,
      nextTriggerInSec: Math.max(0, Math.ceil((TRIGGER_COOLDOWN_MS - (Date.now() - (engineTriggerState.__cfEngineLastTrigger ?? 0))) / 1000)),
    });
  });
}
