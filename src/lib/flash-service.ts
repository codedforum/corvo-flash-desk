import "server-only";
import {
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import bs58 from "bs58";
import { getConfig } from "./config";
import { getCachedReceipt, saveCachedReceipt } from "./receipt-store";
import { rankedRpcEndpoints, rpcFetch } from "./solana-endpoints";

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_SOL_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const PREVIEW_SOL_FUNDER = "So11111111111111111111111111111111111111112";
export const FLASH_SVM_DELEGATE = "3jBWeQrnfEhw5LY53hwcoYKQJsrTUbtLbmGrNYCr1Fiq";
const SPL_TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const TOKEN_PROGRAMS = new Set([SPL_TOKEN_PROGRAM, TOKEN_2022_PROGRAM]);
const SPL_APPROVE_TAG = 4;
const SPL_REVOKE_TAG = 5;
const SPL_SET_AUTHORITY_TAG = 6;
const SPL_APPROVE_CHECKED_TAG = 13;
const U64_MAX = (1n << 64n) - 1n;

const FLASH_RPS = 5;
let flashTokens = FLASH_RPS;
let flashLastRefill = Date.now();

function takeFlashRateToken(): boolean {
  const now = Date.now();
  const elapsedSec = (now - flashLastRefill) / 1000;
  if (elapsedSec > 0) {
    flashTokens = Math.min(FLASH_RPS, flashTokens + elapsedSec * FLASH_RPS);
    flashLastRefill = now;
  }
  if (flashTokens < 1) return false;
  flashTokens -= 1;
  return true;
}

export function getSolanaConnection(): Connection {
  const cfg = getConfig();
  // Connection accepts a fetch, so balance reads, simulation and sends all fail over through the
  // ranked pool instead of pinning every wallet call to one node.
  const primary = rankedRpcEndpoints()[0]?.url ?? cfg.SOLANA_RPC_URL;
  return new Connection(primary, { commitment: "confirmed", fetch: rpcFetch });
}

export type SwapVerification = "confirmed" | "failed_onchain" | "not_signer" | "unable_to_verify";

type RpcTxResult = {
  meta?: { err?: unknown } | null;
  transaction?: { message?: { accountKeys?: unknown[]; header?: { numRequiredSignatures?: number } } };
} | null;

// Confirms a client-reported swap signature on chain. Pruned nodes answer null for older
// transactions, so every node is asked before giving up, and a missing or unreachable answer
// is "unable_to_verify", never a negative result.
export async function verifySwapSignature(signature: string, funder: string): Promise<SwapVerification> {
  // A receipt already read is a settled fact. Pruned history must never turn a
  // previously confirmed signature into an unknown.
  const cached = getCachedReceipt(signature);
  if (cached) {
    if (!cached.signers.includes(funder)) return "not_signer";
    return cached.failed ? "failed_onchain" : "confirmed";
  }
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "getTransaction",
    params: [signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0, encoding: "json" }],
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 2_500));
    for (const endpoint of rankedRpcEndpoints()) {
      let tx: RpcTxResult = null;
      try {
        const res = await fetch(endpoint.url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: AbortSignal.timeout(4_000),
          cache: "no-store",
        });
        if (!res.ok) continue;
        const json = (await res.json().catch(() => null)) as { result?: RpcTxResult } | null;
        tx = json?.result ?? null;
      } catch {
        continue;
      }
      if (!tx) continue;
      const keys = Array.isArray(tx.transaction?.message?.accountKeys) ? tx.transaction!.message!.accountKeys! : [];
      const signers = Number(tx.transaction?.message?.header?.numRequiredSignatures ?? 0);
      const signerKeys = keys.slice(0, Number.isFinite(signers) && signers > 0 ? signers : 1).map(String);
      const failed = Boolean(tx.meta?.err);
      try {
        saveCachedReceipt({
          sig: signature,
          signers: signerKeys,
          failed,
          slot: typeof (tx as { slot?: number }).slot === "number" ? (tx as { slot: number }).slot : null,
          blockTime:
            typeof (tx as { blockTime?: number }).blockTime === "number"
              ? (tx as { blockTime: number }).blockTime
              : null,
          verifiedAt: new Date().toISOString(),
        });
      } catch {
        // caching is an optimisation, never a gate
      }
      if (!signerKeys.includes(funder)) return "not_signer";
      return failed ? "failed_onchain" : "confirmed";
    }
  }
  return "unable_to_verify";
}

export function getFlashSafetyStatus() {
  const cfg = getConfig();
  return {
    configured: Boolean(cfg.FLASH_API_KEY),
    submitEnabled: cfg.FLASH_SUBMIT_ENABLED,
    killSwitch: cfg.FLASH_KILL_SWITCH,
    maxTradeUsd: cfg.FLASH_MAX_TRADE_USD,
    dailyCapUsd: cfg.FLASH_DAILY_CAP_USD,
    maxSlippageBps: cfg.FLASH_MAX_SLIPPAGE_BPS,
    feeBps: cfg.FLASH_FEE_BPS,
    tgAuthConfigured: Boolean(cfg.TG_BOT_TOKEN),
  };
}

async function flashFetch<T>(
  method: "GET" | "POST" | "PATCH",
  endpoint: string,
  body?: Record<string, unknown>
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const cfg = getConfig();
  if (!cfg.FLASH_API_KEY) {
    return { ok: false, status: 503, error: "FLASH_API_KEY is not configured" };
  }
  if (!takeFlashRateToken()) {
    return { ok: false, status: 429, error: "Flash 5 req/s rate limit reached. Retry in a second." };
  }

  const base = cfg.FLASH_API_BASE.replace(/\/+$/, "");
  const url = `${base}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.UPSTREAM_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "x-definitive-api-key": cfg.FLASH_API_KEY,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: "no-store",
    });

    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = { raw: text.slice(0, 240) };
    }

    if (!res.ok) {
      const errObj =
        parsed.error && typeof parsed.error === "object"
          ? (parsed.error as {
              message?: string;
              code?: string;
              details?: Record<string, unknown>;
            })
          : null;
      const baseMsg =
        errObj?.message ||
        errObj?.code ||
        (typeof parsed.message === "string" && parsed.message) ||
        (typeof parsed.error === "string" && parsed.error) ||
        `Flash HTTP ${res.status}`;
      let detailMsg = "";
      if (errObj?.details && typeof errObj.details === "object") {
        detailMsg = Object.entries(errObj.details)
          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
          .join(" | ");
      }
      return {
        ok: false,
        status: res.status,
        error: detailMsg ? `${baseMsg} (${detailMsg.slice(0, 180)})` : baseMsg,
      };
    }

    return { ok: true, data: parsed as T };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Flash request failed";
    return { ok: false, status: 502, error: message };
  } finally {
    clearTimeout(timer);
  }
}

export interface FlashRawSvmInstruction {
  programId: string;
  accounts: Array<{ pubkey: string; isSigner?: boolean; isWritable?: boolean }>;
  data: string;
}

export interface FlashSvmPayload {
  orderMessage?: string;
  nonce?: string;
  deadline?: string | number;
  delegateIx?: FlashRawSvmInstruction | null;
  ataSetupIxs?: FlashRawSvmInstruction[];
  sponsoredDelegateTx?: string | null;
}

export interface FlashQuoteApiResponse {
  quoteId?: string;
  bridgeQuoteId?: string | null;
  orderType?: string;
  targetAsset?: string;
  contraAsset?: string;
  from?: {
    asset?: string;
    amount?: string;
    notional?: string;
    decimals?: number;
  };
  to?: {
    asset?: string;
    amount?: string;
    notional?: string;
    decimals?: number;
  };
  estimatedPriceImpact?: string | number;
  recommendedSlippage?: string | number;
  priceImpact?: string | number;
  maxPriceImpact?: string | number;
  fees?: {
    estimatedFeeNotional?: string | number;
    estimatedFeeBps?: string | number;
  };
  estimatedFee?: {
    notional?: string;
    bps?: string | number;
  };
  fee?: {
    notional?: string;
    bps?: string | number;
  };
  wrap?: {
    svmInstructions?: FlashRawSvmInstruction[];
  } | null;
  svm?: FlashSvmPayload;
  [k: string]: unknown;
}

export async function getFlashSolanaQuote(input: {
  targetAsset: string;
  contraAsset: string;
  side: "buy" | "sell";
  qtyUi: string;
  orderType: "market" | "limit";
  maxSlippageBps: number;
  funderAddress?: string;
  limitNotionalPrice?: string;
}) {
  const cfg = getConfig();
  const spentMint = input.side === "buy" ? input.contraAsset : input.targetAsset;
  const funder = input.funderAddress || PREVIEW_SOL_FUNDER;
  const body: Record<string, unknown> = {
    targetChain: "solana",
    contraChain: "solana",
    targetAsset: input.targetAsset,
    contraAsset: input.contraAsset,
    side: input.side,
    qty: input.qtyUi,
    orderType: input.orderType,
    maxSlippage: String(Math.max(1, input.maxSlippageBps) / 10_000),
    funderAddress: funder,
  };
  if (spentMint === WSOL_MINT) {
    body.svmUseNativeSOL = true;
  }
  if (input.orderType === "limit" && input.limitNotionalPrice) {
    body.limitNotionalPrice = String(input.limitNotionalPrice);
  }
  if (cfg.FLASH_FEE_BPS > 0) {
    body.flashIntegratorFeeBps = String(cfg.FLASH_FEE_BPS);
  }

  return flashFetch<FlashQuoteApiResponse>("POST", "/quote", body);
}

export interface JupiterSimResult {
  venue: "jupiter";
  route: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string | null;
  priceImpactPct: number;
  swapTransaction: string | null;
  unitsConsumed: number | null;
  simErr: unknown;
  simWarning?: string | null;
}

function toJsonSafe(val: unknown): unknown {
  if (val == null) return null;
  try {
    return JSON.parse(
      JSON.stringify(val, (_k, v) => (typeof v === "bigint" ? v.toString() : v))
    );
  } catch {
    return String(val);
  }
}

export async function getJupiterQuoteAndSimulate(input: {
  inputMint: string;
  outputMint: string;
  amountAtomic: string;
  slippageBps: number;
  walletAddress?: string;
}): Promise<{ ok: true; data: JupiterSimResult } | { ok: false; error: string }> {
  const cfg = getConfig();
  const jupBase = cfg.JUPITER_QUOTE_BASE.replace(/\/+$/, "");
  const qUrl = new URL(`${jupBase}/quote`);
  qUrl.searchParams.set("inputMint", input.inputMint);
  qUrl.searchParams.set("outputMint", input.outputMint);
  qUrl.searchParams.set("amount", input.amountAtomic);
  qUrl.searchParams.set("slippageBps", String(input.slippageBps));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.UPSTREAM_TIMEOUT_MS);

  try {
    const qRes = await fetch(qUrl.toString(), {
      headers: { Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    const quoteJson = (await qRes.json()) as {
      error?: string;
      inAmount?: string;
      outAmount?: string;
      otherAmountThreshold?: string;
      priceImpactPct?: string | number;
      routePlan?: Array<{ swapInfo?: { label?: string } }>;
    };
    if (!qRes.ok || quoteJson.error || !quoteJson.outAmount) {
      return {
        ok: false,
        error: quoteJson.error || `Jupiter quote HTTP ${qRes.status}`,
      };
    }

    const routeLabels = (quoteJson.routePlan ?? [])
      .map((r) => r.swapInfo?.label)
      .filter((v): v is string => Boolean(v));

    let swapTransaction: string | null = null;
    let unitsConsumed: number | null = null;
    let simErr: unknown = null;
    let simWarning: string | null = null;

    if (input.walletAddress && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(input.walletAddress)) {
      const sRes = await fetch(`${jupBase}/swap`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          quoteResponse: quoteJson,
          userPublicKey: input.walletAddress,
          wrapAndUnwrapSol: true,
        }),
        signal: controller.signal,
      });
      const swapJson = (await sRes.json()) as {
        swapTransaction?: string;
        error?: string;
      };
      if (swapJson.swapTransaction) {
        swapTransaction = swapJson.swapTransaction;
        try {
          const tx = VersionedTransaction.deserialize(
            Buffer.from(swapJson.swapTransaction, "base64")
          );
          const conn = getSolanaConnection();
          const sim = await conn.simulateTransaction(tx, { sigVerify: false });
          unitsConsumed =
            sim.value?.unitsConsumed != null ? Number(sim.value.unitsConsumed) : null;
          simErr = sim.value?.err ? toJsonSafe(sim.value.err) : null;
          if (simErr && Array.isArray(sim.value?.logs)) {
            const logsText = sim.value.logs.join(" ");
            if (/insufficient lamports/i.test(logsText)) {
              simWarning = "Wallet SOL balance is below requested order + ATA rent.";
            } else if (/insufficient funds/i.test(logsText)) {
              simWarning = "Wallet token balance is below requested sell amount.";
            } else {
              simWarning = "RPC simulation returned an instruction error; verify balance and slippage.";
            }
          }
        } catch (err) {
          simErr = err instanceof Error ? err.message : "Simulation failed";
          simWarning = typeof simErr === "string" ? simErr : "Simulation unavailable";
        }
      }
    }

    return {
      ok: true,
      data: {
        venue: "jupiter",
        route: routeLabels.join(" -> ") || "Jupiter",
        inAmount: quoteJson.inAmount ?? input.amountAtomic,
        outAmount: quoteJson.outAmount,
        otherAmountThreshold: quoteJson.otherAmountThreshold ?? null,
        priceImpactPct: Number(quoteJson.priceImpactPct ?? 0),
        swapTransaction,
        unitsConsumed,
        simErr,
        simWarning,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Jupiter request failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

export function parseFlashOrderMessage(msg: string): { mint: string; amount: bigint } | null {
  const s = String(msg || "");
  if (!/^DFS\|/.test(s)) return null;
  const fields: Record<string, string> = {};
  for (const part of s.split("|").slice(1)) {
    const idx = part.indexOf("=");
    if (idx > 0) fields[part.slice(0, idx)] = part.slice(idx + 1);
  }
  if (!fields.m || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(fields.m)) return null;
  if (!fields.t || !/^\d{1,20}$/.test(fields.t)) return null;
  const amount = BigInt(fields.t);
  if (amount <= 0n || amount > U64_MAX) return null;
  return { mint: fields.m, amount };
}

function decodeApproveInstruction(ix: FlashRawSvmInstruction) {
  if (!ix || !TOKEN_PROGRAMS.has(String(ix.programId))) return null;
  let raw: Buffer;
  try {
    raw = Buffer.from(bs58.decode(String(ix.data)));
  } catch {
    return null;
  }
  const acc = (ix.accounts || []).map((a) => String(a.pubkey));
  if (raw[0] === SPL_APPROVE_TAG && raw.length === 9 && acc.length >= 3) {
    return {
      tag: SPL_APPROVE_TAG,
      program: String(ix.programId),
      source: acc[0],
      mint: null as string | null,
      delegate: acc[1],
      owner: acc[2],
      amount: raw.readBigUInt64LE(1),
      decimals: null as number | null,
    };
  }
  if (raw[0] === SPL_APPROVE_CHECKED_TAG && raw.length === 10 && acc.length >= 4) {
    return {
      tag: SPL_APPROVE_CHECKED_TAG,
      program: String(ix.programId),
      source: acc[0],
      mint: acc[1],
      delegate: acc[2],
      owner: acc[3],
      amount: raw.readBigUInt64LE(1),
      decimals: raw[9],
    };
  }
  return null;
}

function encodeExactApproveData(tag: number, decimals: number | null, exact: bigint): string {
  const out = Buffer.alloc(tag === SPL_APPROVE_CHECKED_TAG ? 10 : 9);
  out[0] = tag;
  out.writeBigUInt64LE(exact, 1);
  if (tag === SPL_APPROVE_CHECKED_TAG) out[9] = Number(decimals ?? 0);
  return bs58.encode(out);
}

function toWeb3Instruction(ix: FlashRawSvmInstruction): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programId),
    keys: (ix.accounts || []).map((a) => ({
      pubkey: new PublicKey(a.pubkey),
      isSigner: Boolean(a.isSigner),
      isWritable: Boolean(a.isWritable),
    })),
    data: Buffer.from(bs58.decode(ix.data)),
  });
}

export async function buildExactFlashSetupTx(input: {
  funder: string;
  orderMessage: string;
  delegateIx?: FlashRawSvmInstruction | null;
  ataSetupIxs?: FlashRawSvmInstruction[];
}) {
  const om = parseFlashOrderMessage(input.orderMessage);
  if (!om) {
    throw new Error("Order message is missing mint or exact amount.");
  }

  const rawInstructions: FlashRawSvmInstruction[] = [];
  for (const ix of input.ataSetupIxs ?? []) {
    if (TOKEN_PROGRAMS.has(String(ix.programId))) {
      try {
        const buf = Buffer.from(bs58.decode(String(ix.data)));
        if (buf[0] === SPL_SET_AUTHORITY_TAG) {
          throw new Error("Setup contains disallowed SetAuthority instruction.");
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes("SetAuthority")) throw err;
      }
    }
    rawInstructions.push(ix);
  }

  let exactified = 0;
  if (input.delegateIx) {
    const dec = decodeApproveInstruction(input.delegateIx);
    if (!dec) {
      throw new Error("Delegation instruction cannot be decoded as SPL Approve.");
    }
    if (dec.delegate !== FLASH_SVM_DELEGATE) {
      throw new Error("Delegation names an unexpected delegate address.");
    }
    if (dec.owner !== input.funder) {
      throw new Error("Delegation owner does not match the connected wallet.");
    }
    if (dec.mint && dec.mint !== om.mint) {
      throw new Error("Delegation mint differs from the order message.");
    }
    const rewritten: FlashRawSvmInstruction = {
      ...input.delegateIx,
      data: encodeExactApproveData(dec.tag, dec.decimals, om.amount),
    };
    rawInstructions.push(rewritten);
    exactified += 1;
  }

  if (rawInstructions.length === 0) {
    return {
      transaction: null,
      exactified: 0,
      allExact: true,
      exactAmountAtomic: om.amount.toString(),
    };
  }

  const conn = getSolanaConnection();
  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({
    payerKey: new PublicKey(input.funder),
    recentBlockhash: blockhash,
    instructions: rawInstructions.map(toWeb3Instruction),
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);

  return {
    transaction: Buffer.from(tx.serialize()).toString("base64"),
    exactified,
    allExact: true,
    exactAmountAtomic: om.amount.toString(),
  };
}

export async function submitFlashOrder(input: {
  quoteId: string;
  targetAsset: string;
  contraAsset: string;
  side: "buy" | "sell";
  qtyUi: string;
  orderType: "market" | "limit";
  funderAddress: string;
  userSignature: string;
  svmNonce?: string;
  svmDeadline?: string | number;
  limitNotionalPrice?: string;
  maxSlippageBps?: number;
}) {
  const cfg = getConfig();
  if (cfg.FLASH_KILL_SWITCH) {
    return { ok: false as const, status: 423, error: "Trading kill switch is active." };
  }
  if (!cfg.FLASH_SUBMIT_ENABLED) {
    return { ok: false as const, status: 403, error: "Flash order submission is disabled in env." };
  }

  const spentMint = input.side === "buy" ? input.contraAsset : input.targetAsset;
  const body: Record<string, unknown> = {
    targetChain: "solana",
    contraChain: "solana",
    targetAsset: input.targetAsset,
    contraAsset: input.contraAsset,
    side: input.side,
    qty: input.qtyUi,
    orderType: input.orderType,
    quoteId: input.quoteId,
    funderAddress: input.funderAddress,
    userSignature: input.userSignature,
  };
  if (spentMint === WSOL_MINT) body.svmUseNativeSOL = true;
  if (input.svmNonce) body.svmNonce = input.svmNonce;
  if (input.svmDeadline != null) body.svmDeadline = input.svmDeadline;
  if (input.maxSlippageBps) {
    body.maxSlippage = String(input.maxSlippageBps / 10_000);
  }
  if (input.orderType === "limit" && input.limitNotionalPrice) {
    body.limitNotionalPrice = input.limitNotionalPrice;
  }
  if (cfg.FLASH_FEE_BPS > 0) {
    body.flashIntegratorFeeBps = String(cfg.FLASH_FEE_BPS);
  }

  return flashFetch<{ orderId?: string; status?: string; [k: string]: unknown }>(
    "POST",
    "/order",
    body
  );
}

export async function listFlashOrders(funderAddress: string) {
  const q = new URLSearchParams({
    funderAddress,
    pageSize: "30",
  });
  return flashFetch<{ orders?: Array<Record<string, unknown>>; [k: string]: unknown }>(
    "GET",
    `/orders?${q.toString()}`
  );
}

export async function getFlashOrderDetail(orderId: string, funderAddress: string) {
  const q = new URLSearchParams({ funderAddress });
  return flashFetch<Record<string, unknown>>(
    "GET",
    `/orders/${encodeURIComponent(orderId)}?${q.toString()}`
  );
}

export async function cancelFlashOrder(
  orderId: string,
  cancelMessage: string,
  userSignature: string
) {
  return flashFetch<Record<string, unknown>>(
    "POST",
    `/orders/${encodeURIComponent(orderId)}/cancel`,
    { cancelMessage, userSignature }
  );
}

export interface FlashDelegatedAccount {
  tokenAccount: string;
  mint: string;
  programId: string;
  delegate: string;
  delegatedAmountUi: string | null;
  delegatedAmountRaw: string;
}

export async function listFlashDelegations(owner: string): Promise<FlashDelegatedAccount[]> {
  const conn = getSolanaConnection();
  const ownerPk = new PublicKey(owner);
  const results = await Promise.allSettled([
    conn.getParsedTokenAccountsByOwner(ownerPk, { programId: new PublicKey(SPL_TOKEN_PROGRAM) }),
    conn.getParsedTokenAccountsByOwner(ownerPk, { programId: new PublicKey(TOKEN_2022_PROGRAM) }),
  ]);

  const delegated: FlashDelegatedAccount[] = [];
  results.forEach((res, idx) => {
    if (res.status !== "fulfilled") return;
    const programId = idx === 0 ? SPL_TOKEN_PROGRAM : TOKEN_2022_PROGRAM;
    for (const item of res.value.value) {
      const info = item.account?.data?.parsed?.info as
        | {
            mint?: string;
            delegate?: string;
            delegatedAmount?: { amount?: string; uiAmountString?: string };
          }
        | undefined;
      if (!info?.delegate || info.delegate !== FLASH_SVM_DELEGATE) continue;
      delegated.push({
        tokenAccount: item.pubkey.toBase58(),
        mint: String(info.mint ?? ""),
        programId,
        delegate: info.delegate,
        delegatedAmountUi: info.delegatedAmount?.uiAmountString ?? null,
        delegatedAmountRaw: String(info.delegatedAmount?.amount ?? "0"),
      });
    }
  });
  return delegated;
}

export async function buildRevokeDelegationTx(input: {
  owner: string;
  tokenAccount: string;
  programId?: string;
}): Promise<{ transaction: string }> {
  const program =
    input.programId && TOKEN_PROGRAMS.has(input.programId)
      ? input.programId
      : SPL_TOKEN_PROGRAM;
  const conn = getSolanaConnection();
  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const ix = new TransactionInstruction({
    programId: new PublicKey(program),
    keys: [
      { pubkey: new PublicKey(input.tokenAccount), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(input.owner), isSigner: true, isWritable: false },
    ],
    data: Buffer.from([SPL_REVOKE_TAG]),
  });

  const msg = new TransactionMessage({
    payerKey: new PublicKey(input.owner),
    recentBlockhash: blockhash,
    instructions: [ix],
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  return {
    transaction: Buffer.from(tx.serialize()).toString("base64"),
  };
}

export interface FlashSearchAsset {
  chain: string;
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  price?: string | number;
  marketCap?: string | number;
  liquidity?: string | number;
  volume24h?: string | number;
  priceChange24h?: string | number;
  holders?: number;
  imageUrl?: string;
  riskFlagged?: boolean;
}

export async function searchFlashSolanaAssets(query: string, limit = 12) {
  const q = query.trim();
  if (!q) return { ok: false as const, status: 400, error: "Query is required" };
  const params = new URLSearchParams({
    query: q,
    chain: "solana",
    limit: String(Math.max(1, Math.min(25, limit))),
  });
  return flashFetch<{ assets?: FlashSearchAsset[] }>(
    "GET",
    `/search?${params.toString()}`
  );
}

export interface FlashBalanceItem {
  chain: string;
  address: string;
  symbol: string;
  tokenDecimals?: number;
  balance?: string | number;
  notional?: string | number;
  priceChange24h?: string | number;
  imageUrl?: string;
  isNative?: boolean;
}

export async function getFlashWalletBalances(address: string) {
  const a = address.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) {
    return { ok: false as const, status: 400, error: "Invalid Solana address" };
  }
  return flashFetch<{ balances?: FlashBalanceItem[] }>(
    "GET",
    `/balances/${encodeURIComponent(a)}`
  );
}

export interface RpcTokenHolding {
  mint: string;
  tokenAccount: string;
  amountUi: number;
  amountRaw: string;
  decimals: number;
  programId: string;
  isNative: boolean;
}

export async function getSolanaWalletRpcPortfolio(owner: string): Promise<{
  nativeSol: number;
  holdings: RpcTokenHolding[];
}> {
  const conn = getSolanaConnection();
  const ownerPk = new PublicKey(owner);
  const [lamportsRes, splRes, token22Res] = await Promise.allSettled([
    conn.getBalance(ownerPk, "confirmed"),
    conn.getParsedTokenAccountsByOwner(ownerPk, { programId: new PublicKey(SPL_TOKEN_PROGRAM) }),
    conn.getParsedTokenAccountsByOwner(ownerPk, { programId: new PublicKey(TOKEN_2022_PROGRAM) }),
  ]);

  const nativeSol =
    lamportsRes.status === "fulfilled" ? Number(lamportsRes.value) / 1_000_000_000 : 0;

  const holdings: RpcTokenHolding[] = [];
  const parseList = (
    res: typeof splRes,
    programId: string
  ) => {
    if (res.status !== "fulfilled") return;
    for (const item of res.value.value) {
      const info = item.account?.data?.parsed?.info as
        | {
            mint?: string;
            tokenAmount?: { amount?: string; decimals?: number; uiAmount?: number | null };
          }
        | undefined;
      const amountUi = Number(info?.tokenAmount?.uiAmount ?? 0);
      if (!info?.mint || !(amountUi > 0)) continue;
      holdings.push({
        mint: info.mint,
        tokenAccount: item.pubkey.toBase58(),
        amountUi,
        amountRaw: String(info.tokenAmount?.amount ?? "0"),
        decimals: Number(info.tokenAmount?.decimals ?? 0),
        programId,
        isNative: false,
      });
    }
  };
  parseList(splRes, SPL_TOKEN_PROGRAM);
  parseList(token22Res, TOKEN_2022_PROGRAM);

  return { nativeSol, holdings };
}

