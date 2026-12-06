import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { getStudyOverview } from "@/lib/study-service";
import { getStudyEngineTelemetry } from "@/lib/study-sync";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    await getStudyEngineTelemetry(false).catch(() => null);
    const overview = getStudyOverview();
    return NextResponse.json(overview);
  });
}
