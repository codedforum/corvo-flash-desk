import "server-only";
import { getConfig } from "./config";
import {
  hostOf,
  rankEndpoints,
  recordFailure,
  recordSuccess,
  type EndpointState,
  type RankedEndpoint,
} from "../../lib/rpc-rank.mjs";

export interface RpcEndpoint {
  url: string;
  label: string;
}

// One process-wide health table. It survives between requests, so a node that just rate limited us is
// skipped for the next caller instead of being tried again by every request.
const globalForRpc = globalThis as unknown as {
  __corvoRpcState?: Record<string, EndpointState>;
  __corvoRpcChecked?: number;
};
const state: Record<string, EndpointState> =
  globalForRpc.__corvoRpcState ?? (globalForRpc.__corvoRpcState = {});

const VERIFIED_KEYLESS_FALLBACKS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com",
  "https://api.mainnet.solana.com",
];

export function rpcEndpoints(): RpcEndpoint[] {
  const cfg = getConfig();
  const listed = String(cfg.SOLANA_RPC_URLS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const all = [
    cfg.SOLANA_RPC_URL,
    ...listed,
    cfg.SOLANA_RPC_FALLBACK_1,
    cfg.SOLANA_RPC_FALLBACK_2,
    ...VERIFIED_KEYLESS_FALLBACKS,
  ].filter(Boolean);
  const seen = new Set<string>();
  const out: RpcEndpoint[] = [];
  for (const url of all) {
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ url, label: hostOf(url) });
  }
  return out;
}

export function rankedRpcEndpoints(): RankedEndpoint[] {
  return rankEndpoints(rpcEndpoints(), state) as RankedEndpoint[];
}

export function rpcHealth(): Array<{ label: string; ewmaMs: number | null; fails: number; coolingForMs: number }> {
  return rankedRpcEndpoints().map((e) => ({
    label: e.label ?? hostOf(e.url),
    ewmaMs: e.ewma === null ? null : Math.round(e.ewma),
    fails: e.fails,
    coolingForMs: e.downFor,
  }));
}

// A fetch that tries the ranked pool in order. Connection accepts it, so every SDK call fails over,
// not just the helpers that read the pool directly.
const ATTEMPT_TIMEOUT_MS = Number(process.env.SOLANA_RPC_ATTEMPT_TIMEOUT_MS || 6000);

export async function rpcFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const endpoints = rankedRpcEndpoints();
  let lastError: unknown = null;
  for (const endpoint of endpoints) {
    const started = Date.now();
    try {
      // Bound each node, not the whole draw. A node that hangs is skipped in seconds, not minutes.
      const signal = AbortSignal.timeout(ATTEMPT_TIMEOUT_MS);
      const res = await globalThis.fetch(endpoint.url, { ...(init || {}), signal });
      const ms = Date.now() - started;
      if (res.ok) {
        recordSuccess(state, endpoint.url, ms);
        return res;
      }
      recordFailure(state, endpoint.url, res.status);
      // A 429 or a 5xx is "try the next node". Any other 4xx is the node's real answer.
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`rpc ${endpoint.label} answered ${res.status}`);
        continue;
      }
      return res;
    } catch (err) {
      recordFailure(state, endpoint.url, 0);
      lastError = err;
    }
  }
  throw lastError ?? new Error("every configured Solana RPC endpoint failed");
}

export function noteRpcOk(url: string, ms: number) {
  recordSuccess(state, url, ms);
}
export function noteRpcFail(url: string, status: number) {
  recordFailure(state, url, status);
}
