import "server-only";
import { serverCache } from "./cache";
import { getConfig } from "./config";

interface RpcJsonResponse<T> {
  result?: T;
  error?: { message?: string };
}

export interface SolanaRpcHealth {
  status: "OK" | "DEGRADED" | "DOWN";
  activeEndpointLabel: string;
  slot: number | null;
  latencyMs: number | null;
}

async function callSolanaRpcWithFailover<T>(
  method: string,
  params: unknown[] = []
): Promise<{ endpointLabel: string; result: T; latencyMs: number } | null> {
  const cfg = getConfig();
  const endpoints: Array<{ label: string; url: string }> = [
    { label: "PRIMARY", url: cfg.SOLANA_RPC_URL },
    { label: "FALLBACK_1", url: cfg.SOLANA_RPC_FALLBACK_1 },
    { label: "FALLBACK_2", url: cfg.SOLANA_RPC_FALLBACK_2 },
  ];

  for (const endpoint of endpoints) {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(3500, cfg.UPSTREAM_TIMEOUT_MS));
    try {
      const response = await fetch(endpoint.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) continue;
      const json = (await response.json()) as RpcJsonResponse<T>;
      if (json.result !== undefined) {
        return {
          endpointLabel: endpoint.label,
          result: json.result,
          latencyMs: Date.now() - started,
        };
      }
    } catch {
      // Try next configured fallback endpoint
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}

export async function getSolanaRpcHealth(): Promise<SolanaRpcHealth> {
  const cfg = getConfig();

  const { data } = await serverCache.getOrFetch("rpc:solana:slot", cfg.CACHE_TTL_MS, async () => {
    const res = await callSolanaRpcWithFailover<number>("getSlot");
    if (res && typeof res.result === "number") {
      return {
        status: res.endpointLabel === "PRIMARY" ? ("OK" as const) : ("DEGRADED" as const),
        activeEndpointLabel: res.endpointLabel,
        slot: res.result,
        latencyMs: res.latencyMs,
      };
    }

    return {
      status: "DOWN" as const,
      activeEndpointLabel: "NONE",
      slot: null,
      latencyMs: null,
    };
  });

  return data;
}

export async function getSolanaAccountBalance(address: string): Promise<{
  checked: boolean;
  lamports: number | null;
  solBalance: number | null;
  slot: number | null;
  endpointLabel: string;
}> {
  const cfg = getConfig();
  const { data } = await serverCache.getOrFetch(
    `rpc:solana:balance:${address}`,
    cfg.CACHE_TTL_MS,
    async () => {
      const res = await callSolanaRpcWithFailover<{
        context?: { slot?: number };
        value?: number;
      }>("getBalance", [address, { commitment: "confirmed" }]);

      if (res && typeof res.result?.value === "number") {
        const lamports = res.result.value;
        return {
          checked: true,
          lamports,
          solBalance: lamports / 1_000_000_000,
          slot: res.result.context?.slot ?? null,
          endpointLabel: res.endpointLabel,
        };
      }

      return {
        checked: false,
        lamports: null,
        solBalance: null,
        slot: null,
        endpointLabel: "NONE",
      };
    }
  );
  return data;
}
