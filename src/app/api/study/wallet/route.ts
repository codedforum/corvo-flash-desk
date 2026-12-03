import { NextRequest, NextResponse } from "next/server";
import { searchParamsToObject, withApiGuard } from "@/lib/api-handler";
import { WalletRankQuerySchema } from "@/lib/study-schemas";
import { getWalletRank } from "@/lib/study-service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = searchParamsToObject(request.nextUrl);
    const query = WalletRankQuerySchema.parse({
      address: raw.address && raw.address.trim() ? raw.address : undefined,
    });

    const data = await getWalletRank(query.address);
    return NextResponse.json(data);
  });
}
