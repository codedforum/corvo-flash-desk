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

export async function POST(request: NextRequest) {
  return withApiGuard(request, async () => {
    const triggered = await triggerRemoteEngineCycle();
    const telemetry = await getStudyEngineTelemetry(true);
    return NextResponse.json({
      ...telemetry,
      triggered,
    });
  });
}
