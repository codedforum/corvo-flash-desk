import { NextRequest, NextResponse } from "next/server";
import { autopsyHttpCacheHeaders, searchParamsToObject, withApiGuard } from "@/lib/api-handler";
import { listAutopsyTokens } from "@/lib/autopsy-service";
import { AutopsyQuerySchema } from "@/lib/study-schemas";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = searchParamsToObject(request.nextUrl);
    const parsed = AutopsyQuerySchema.parse(raw);
    const refresh = parsed.refresh === "true";
    const data = await listAutopsyTokens(refresh);
    return NextResponse.json(data, { headers: autopsyHttpCacheHeaders(refresh) });
  });
}
