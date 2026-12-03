import { NextRequest, NextResponse } from "next/server";
import { searchParamsToObject, withApiGuard } from "@/lib/api-handler";
import { SolanaBase58Schema, StudyMatrixQuerySchema } from "@/lib/study-schemas";
import { getStudyMatrix } from "@/lib/study-service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = searchParamsToObject(request.nextUrl);
    const parsed = StudyMatrixQuerySchema.parse(raw);

    let selectedWallet: string | undefined;
    if (raw.wallet && raw.wallet.trim()) {
      selectedWallet = SolanaBase58Schema.parse(raw.wallet.trim());
    }

    const matrix = getStudyMatrix({
      cohort: parsed.cohort,
      filter: parsed.filter,
      search: parsed.search,
      token: parsed.token,
      page: parsed.page,
      perPage: parsed.perPage,
      selectedWallet,
    });

    return NextResponse.json(matrix);
  });
}
