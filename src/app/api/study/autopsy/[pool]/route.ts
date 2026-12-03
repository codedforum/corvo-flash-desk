import { NextRequest, NextResponse } from "next/server";
import { searchParamsToObject, withApiGuard } from "@/lib/api-handler";
import { getAutopsyDetail } from "@/lib/autopsy-service";
import { AutopsyPoolParamSchema, AutopsyQuerySchema } from "@/lib/study-schemas";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ pool: string }> }
) {
  return withApiGuard(request, async () => {
    const { pool } = await context.params;
    const validPool = AutopsyPoolParamSchema.parse(pool);
    const raw = searchParamsToObject(request.nextUrl);
    const parsed = AutopsyQuerySchema.parse(raw);

    const result = await getAutopsyDetail(validPool, parsed.refresh === "true");
    return NextResponse.json({
      ...result.data,
      cache: result.cache,
    });
  });
}
