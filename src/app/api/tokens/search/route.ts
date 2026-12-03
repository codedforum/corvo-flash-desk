import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { serverCache } from "@/lib/cache";
import {
  getFlashSafetyStatus,
  searchFlashSolanaAssets,
  WSOL_MINT,
} from "@/lib/flash-service";
import { fetchCgJson } from "@/lib/gate-service";

export const dynamic = "force-dynamic";

export interface UnifiedTokenResult {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
  holders: number | null;
  buys24h: number | null;
  sells24h: number | null;
  poolAddress: string | null;
  poolName: string | null;
  poolCreatedAt: string | null;
  imageUrl: string | null;
  riskFlagged: boolean;
  flashRoutable: boolean;
  coingeckoIndexed: boolean;
}

const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const q = (request.nextUrl.searchParams.get("q") || "SOL").trim();
    const cleanQ = q.slice(0, 64) || "SOL";
    const isMint = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(cleanQ);
    const safety = getFlashSafetyStatus();

    const { data, cache } = await serverCache.getOrFetch(
      `tokens:search:${cleanQ.toLowerCase()}`,
      30_000,
      async () => {
        const [flashRes, cgSearchRes, cgDirectTokenRes] = await Promise.all([
          safety.configured
            ? searchFlashSolanaAssets(cleanQ, 12)
            : Promise.resolve({ ok: false as const, status: 503, error: "Disabled" }),
          fetchCgJson<{
            data?: Array<{
              attributes?: {
                address?: string;
                name?: string;
                pool_created_at?: string;
                reserve_in_usd?: string;
                base_token_price_usd?: string;
                fdv_usd?: string;
                market_cap_usd?: string;
                volume_usd?: { h24?: string };
                price_change_percentage?: { h24?: string };
                transactions?: { h24?: { buys?: number; sells?: number } };
              };
              relationships?: {
                base_token?: { data?: { id?: string } };
              };
            }>;
            included?: Array<{
              id?: string;
              type?: string;
              attributes?: {
                address?: string;
                symbol?: string;
                name?: string;
                decimals?: number;
                image_url?: string;
              };
            }>;
          }>(
            `/onchain/search/pools?query=${encodeURIComponent(cleanQ)}&network=solana&include=base_token`
          ),
          isMint
            ? fetchCgJson<{
                data?: {
                  attributes?: {
                    address?: string;
                    symbol?: string;
                    name?: string;
                    decimals?: number;
                    price_usd?: string;
                    market_cap_usd?: string;
                    fdv_usd?: string;
                    volume_usd?: { h24?: string };
                    image_url?: string;
                    holders?: { count?: number };
                  };
                };
              }>(`/onchain/networks/solana/tokens/${encodeURIComponent(cleanQ)}/info`)
            : Promise.resolve(null),
        ]);

        const byMint = new Map<string, UnifiedTokenResult>();

        if (flashRes.ok && Array.isArray(flashRes.data?.assets)) {
          for (const a of flashRes.data.assets) {
            if (!a.address || a.chain !== "solana") continue;
            const chgFrac = numOrNull(a.priceChange24h);
            byMint.set(a.address, {
              mint: a.address,
              symbol: a.symbol || "TOKEN",
              name: a.name || a.symbol || "Solana Token",
              decimals: Number.isFinite(Number(a.decimals)) ? Number(a.decimals) : null,
              priceUsd: numOrNull(a.price),
              marketCapUsd: numOrNull(a.marketCap),
              liquidityUsd: numOrNull(a.liquidity),
              volume24hUsd: numOrNull(a.volume24h),
              priceChange24hPct: chgFrac !== null ? Number((chgFrac * 100).toFixed(2)) : null,
              holders: typeof a.holders === "number" ? a.holders : null,
              buys24h: null,
              sells24h: null,
              poolAddress: null,
              poolName: null,
              poolCreatedAt: null,
              imageUrl: a.imageUrl || null,
              riskFlagged: Boolean(a.riskFlagged),
              flashRoutable: true,
              coingeckoIndexed: false,
            });
          }
        }

        const includedTokens = new Map<
          string,
          { symbol?: string; name?: string; decimals?: number; image_url?: string; address?: string }
        >();
        for (const inc of cgSearchRes.data?.included ?? []) {
          if (inc.id && inc.type === "token" && inc.attributes) {
            includedTokens.set(inc.id, inc.attributes);
          }
        }

        for (const pool of cgSearchRes.data?.data ?? []) {
          const baseId = pool.relationships?.base_token?.data?.id || "";
          const mint = baseId.startsWith("solana_") ? baseId.slice(7) : "";
          if (!mint) continue;
          const inc = includedTokens.get(baseId);
          const attr = pool.attributes ?? {};
          const existing = byMint.get(mint);

          const poolLiq = numOrNull(attr.reserve_in_usd);
          const poolVol = numOrNull(attr.volume_usd?.h24);
          const poolChg = numOrNull(attr.price_change_percentage?.h24);
          const buys = Number(attr.transactions?.h24?.buys ?? 0);
          const sells = Number(attr.transactions?.h24?.sells ?? 0);

          if (existing) {
            existing.coingeckoIndexed = true;
            if (!existing.poolAddress || (poolVol ?? 0) > (existing.volume24hUsd ?? 0)) {
              existing.poolAddress = attr.address || existing.poolAddress;
              existing.poolName = attr.name || existing.poolName;
              existing.poolCreatedAt = attr.pool_created_at || existing.poolCreatedAt;
              existing.buys24h = buys;
              existing.sells24h = sells;
            }
            existing.liquidityUsd = existing.liquidityUsd ?? poolLiq;
            existing.volume24hUsd = existing.volume24hUsd ?? poolVol;
            existing.priceUsd = existing.priceUsd ?? numOrNull(attr.base_token_price_usd);
            existing.marketCapUsd =
              existing.marketCapUsd ?? numOrNull(attr.market_cap_usd ?? attr.fdv_usd);
            existing.priceChange24hPct = existing.priceChange24hPct ?? poolChg;
            existing.imageUrl = existing.imageUrl ?? inc?.image_url ?? null;
          } else {
            byMint.set(mint, {
              mint,
              symbol: inc?.symbol || (attr.name?.split("/")[0]?.trim() ?? "TOKEN"),
              name: inc?.name || attr.name || "Solana Pool",
              decimals: inc?.decimals ?? null,
              priceUsd: numOrNull(attr.base_token_price_usd),
              marketCapUsd: numOrNull(attr.market_cap_usd ?? attr.fdv_usd),
              liquidityUsd: poolLiq,
              volume24hUsd: poolVol,
              priceChange24hPct: poolChg,
              holders: null,
              buys24h: buys,
              sells24h: sells,
              poolAddress: attr.address || null,
              poolName: attr.name || null,
              poolCreatedAt: attr.pool_created_at || null,
              imageUrl: inc?.image_url || null,
              riskFlagged: false,
              flashRoutable: false,
              coingeckoIndexed: true,
            });
          }
        }

        if (cgDirectTokenRes?.ok && cgDirectTokenRes.data?.data?.attributes) {
          const infoAttr = cgDirectTokenRes.data.data.attributes;
          const mint = cleanQ;
          const prev = byMint.get(mint);
          if (prev) {
            prev.coingeckoIndexed = true;
            prev.holders = prev.holders ?? infoAttr.holders?.count ?? null;
            prev.priceUsd = prev.priceUsd ?? numOrNull(infoAttr.price_usd);
            prev.marketCapUsd =
              prev.marketCapUsd ?? numOrNull(infoAttr.market_cap_usd ?? infoAttr.fdv_usd);
            prev.imageUrl = prev.imageUrl ?? infoAttr.image_url ?? null;
          } else {
            byMint.set(mint, {
              mint,
              symbol: infoAttr.symbol || "TOKEN",
              name: infoAttr.name || infoAttr.symbol || "Solana Token",
              decimals: infoAttr.decimals ?? null,
              priceUsd: numOrNull(infoAttr.price_usd),
              marketCapUsd: numOrNull(infoAttr.market_cap_usd ?? infoAttr.fdv_usd),
              liquidityUsd: null,
              volume24hUsd: numOrNull(infoAttr.volume_usd?.h24),
              priceChange24hPct: null,
              holders: infoAttr.holders?.count ?? null,
              buys24h: null,
              sells24h: null,
              poolAddress: null,
              poolName: null,
              poolCreatedAt: null,
              imageUrl: infoAttr.image_url || null,
              riskFlagged: false,
              flashRoutable: false,
              coingeckoIndexed: true,
            });
          }
        }

        const results = Array.from(byMint.values()).sort((a, b) => {
          if (a.mint === cleanQ) return -1;
          if (b.mint === cleanQ) return 1;
          if (a.mint === WSOL_MINT && cleanQ.toUpperCase() === "SOL") return -1;
          if (b.mint === WSOL_MINT && cleanQ.toUpperCase() === "SOL") return 1;
          const scoreA = (a.volume24hUsd ?? 0) + (a.flashRoutable ? 50_000 : 0);
          const scoreB = (b.volume24hUsd ?? 0) + (b.flashRoutable ? 50_000 : 0);
          return scoreB - scoreA;
        });

        return results.slice(0, 18);
      },
      { allowStaleOnError: true }
    );

    return NextResponse.json({
      query: cleanQ,
      count: data.length,
      tokens: data,
      sources: ["Definitive Flash /search", "CoinGecko Onchain /search/pools"],
      cache,
      attribution: "Data by CoinGecko API",
    });
  });
}
