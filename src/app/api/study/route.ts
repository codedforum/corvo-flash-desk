import fs from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { serverCache } from "@/lib/cache";
import { getConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const cfg = getConfig();
    const dataPath = path.isAbsolute(cfg.STUDY_DATA_PATH)
      ? cfg.STUDY_DATA_PATH
      : path.resolve(process.cwd(), cfg.STUDY_DATA_PATH);

    const { data, cache } = await serverCache.getOrFetch(
      `raw:study:${dataPath}`,
      cfg.CACHE_TTL_MS,
      async () => {
        const raw = await fs.readFile(dataPath, "utf8");
        return JSON.parse(raw) as Record<string, unknown>;
      },
      { allowStaleOnError: true }
    );

    const sp = request.nextUrl.searchParams;
    const summaryOnly = sp.get("summary") === "1" || sp.get("summary") === "true";
    const pageRaw = Number(sp.get("page") || "0");
    const perPageRaw = Number(sp.get("perPage") || "100");
    const rows = Array.isArray(data.rows) ? data.rows : [];
    const tokens = Array.isArray(data.tokens) ? data.tokens : [];

    if (summaryOnly) {
      return NextResponse.json({
        generated: data.generated,
        calls: data.calls,
        tokensCount: tokens.length,
        rowsCount: rows.length,
        tokens: tokens.slice(0, 25),
        cache,
      });
    }

    if (Number.isInteger(pageRaw) && pageRaw >= 1) {
      const perPage = Number.isInteger(perPageRaw)
        ? Math.min(250, Math.max(10, perPageRaw))
        : 100;
      const start = (pageRaw - 1) * perPage;
      const sliced = rows.slice(start, start + perPage);
      return NextResponse.json({
        generated: data.generated,
        calls: data.calls,
        tokens,
        rows: sliced,
        pagination: {
          page: pageRaw,
          perPage,
          totalRows: rows.length,
          totalPages: Math.max(1, Math.ceil(rows.length / perPage)),
        },
        cache,
      });
    }

    return NextResponse.json({
      ...data,
      cache,
    });
  });
}
