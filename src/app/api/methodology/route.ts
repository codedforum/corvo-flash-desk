import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { getMethodologyData } from "@/lib/gate-service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const data = await getMethodologyData();
    return NextResponse.json(data);
  });
}
