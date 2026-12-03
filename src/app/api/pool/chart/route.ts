import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { searchParamsToObject, withApiGuard } from "@/lib/api-handler";
import { serverCache } from "@/lib/cache";
import { fetchCgJson } from "@/lib/gate-service";

export const dynamic = "force-dynamic";

const ChartQuerySchema = z.object({
  pool: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,48}$/),
  tf: z.enum(["1m", "5m", "15m", "1h"]).optional().default("5m"),
});

export interface ChartCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const TF_MAP: Record<"1m" | "5m" | "15m" | "1h", { path: string; aggregate: number }> = {
  "1m": { path: "minute", aggregate: 1 },
  "5m": { path: "minute", aggregate: 5 },
  "15m": { path: "minute", aggregate: 15 },
  "1h": { path: "hour", aggregate: 1 },
};

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = searchParamsToObject(request.nextUrl);
    const parsed = ChartQuerySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Valid Solana pool address and timeframe required." },
        { status: 400 }
      );
    }

    const { pool, tf } = parsed.data;
    const spec = TF_MAP[tf];
    const endpoint = `/onchain/networks/solana/pools/${encodeURIComponent(pool)}/ohlcv/${spec.path}?aggregate=${spec.aggregate}&limit=48&currency=usd`;

    const { data, cache } = await serverCache.getOrFetch(
      `pool:chart:${pool}:${tf}`,
      45_000,
      async () => {
        const res = await fetchCgJson<{
          data?: {
            attributes?: {
              ohlcv_list?: Array<[number, number, number, number, number, number]>;
            };
          };
        }>(endpoint);

        const list = res.data?.data?.attributes?.ohlcv_list ?? [];
        const candles: ChartCandle[] = list
          .map((row) => ({
            timestamp: Number(row[0]),
            open: Number(row[1]),
            high: Number(row[2]),
            low: Number(row[3]),
            close: Number(row[4]),
            volume: Number(row[5] ?? 0),
          }))
          .filter(
            (c) =>
              Number.isFinite(c.timestamp) &&
              Number.isFinite(c.open) &&
              Number.isFinite(c.close) &&
              c.high > 0
          )
          .sort((a, b) => a.timestamp - b.timestamp);

        return { candles, status: res.status };
      },
      { allowStaleOnError: true }
    );

    return NextResponse.json({
      pool,
      tf,
      candles: data.candles,
      endpoint,
      cache,
      attribution: "Data by CoinGecko API",
    });
  });
}
