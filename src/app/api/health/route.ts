import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { serverCache } from "@/lib/cache";
import { getPublicClientSettings } from "@/lib/config";
import { getSolanaRpcHealth } from "@/lib/solana-rpc";
import { rpcHealth } from "@/lib/solana-endpoints";
import { receiptCacheStats } from "@/lib/receipt-store";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const settings = getPublicClientSettings();
    const solanaRpc = await getSolanaRpcHealth();

    return NextResponse.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      cache: serverCache.stats(),
      solanaRpc,
      rpcPool: rpcHealth(),
      receiptCache: receiptCacheStats(),
      settings,
    });
  });
}
