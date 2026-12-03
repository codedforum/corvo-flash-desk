import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { getStudyOverview } from "@/lib/study-service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const overview = getStudyOverview();
    return NextResponse.json(overview);
  });
}
