import "server-only";
import { serverCache } from "./cache";
import { getConfig } from "./config";
import { noteRpcFail, noteRpcOk, rankedRpcEndpoints } from "./solana-endpoints";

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
  const endpoints = rankedRpcEndpoints().map((e) => ({ label: e.label ?? "RPC", url: e.url }));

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
      if (!response.ok) {
        noteRpcFail(endpoint.url, response.status);
        continue;
      }
      const json = (await response.json()) as RpcJsonResponse<T>;
      if (json.result !== undefined) {
        const latencyMs = Date.now() - started;
        noteRpcOk(endpoint.url, latencyMs);
        return { endpointLabel: endpoint.label, result: json.result, latencyMs };
      }
      noteRpcFail(endpoint.url, response.status);
    } catch {
      noteRpcFail(endpoint.url, 0);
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
      // The pool is ranked, so any answer is healthy. The label says which node served it.
      return {
        status: "OK" as const,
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

export interface SolanaMintSecurity {
  checked: boolean;
  program: "spl-token" | "spl-token-2022" | "unknown";
  isToken2022: boolean;
  permanentDelegate: boolean;
  transferHook: boolean;
  nonTransferable: boolean;
  transferFeeBps: number | null;
  extensions: string[];
  endpointLabel: string;
}

export async function getSolanaMintSecurity(mint: string): Promise<SolanaMintSecurity> {
  const { data } = await serverCache.getOrFetch(
    `rpc:solana:mint-sec:${mint}`,
    300_000,
    async () => {
      const res = await callSolanaRpcWithFailover<{
        value?: {
          owner?: string;
          data?: {
            program?: string;
            parsed?: {
              info?: {
                extensions?: Array<{
                  extension?: string;
                  state?: Record<string, unknown>;
                }>;
              };
            };
          };
        } | null;
      }>("getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "confirmed" }]);

      if (!res?.result?.value) {
        return {
          checked: false,
          program: "unknown" as const,
          isToken2022: false,
          permanentDelegate: false,
          transferHook: false,
          nonTransferable: false,
          transferFeeBps: null,
          extensions: [],
          endpointLabel: res?.endpointLabel ?? "NONE",
        };
      }

      const owner = res.result.value.owner ?? "";
      const parsedProgram = res.result.value.data?.program ?? "";
      const isToken2022 =
        owner === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" ||
        parsedProgram === "spl-token-2022";
      const program = isToken2022
        ? ("spl-token-2022" as const)
        : parsedProgram === "spl-token" || owner === "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        ? ("spl-token" as const)
        : ("unknown" as const);

      const rawExts = res.result.value.data?.parsed?.info?.extensions ?? [];
      const extNames: string[] = [];
      let permanentDelegate = false;
      let transferHook = false;
      let nonTransferable = false;
      let transferFeeBps: number | null = null;

      for (const ext of rawExts) {
        const name = String(ext?.extension ?? "").trim();
        if (!name) continue;
        extNames.push(name);
        const lower = name.toLowerCase();
        if (lower === "permanentdelegate" && ext.state?.delegate) {
          permanentDelegate = true;
        }
        if (lower === "transferhook" && ext.state?.programId) {
          transferHook = true;
        }
        if (lower === "nontransferable") {
          nonTransferable = true;
        }
        if (lower === "transferfeeconfig") {
          const newer = ext.state?.newerTransferFee as { transferFeeBasisPoints?: unknown } | undefined;
          const older = ext.state?.olderTransferFee as { transferFeeBasisPoints?: unknown } | undefined;
          const bps = Number(newer?.transferFeeBasisPoints ?? older?.transferFeeBasisPoints ?? NaN);
          if (Number.isFinite(bps) && bps > 0) {
            transferFeeBps = bps;
          }
        }
      }

      return {
        checked: true,
        program,
        isToken2022,
        permanentDelegate,
        transferHook,
        nonTransferable,
        transferFeeBps,
        extensions: extNames,
        endpointLabel: res.endpointLabel,
      };
    }
  );
  return data;
}
