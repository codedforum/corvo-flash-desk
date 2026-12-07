#!/usr/bin/env node
/**
 * Places one gated mainnet fill through the desk and records it in the proof ledger.
 *
 * It buys (or sells) a fixed dollar amount of a token that the live gate has
 * unlocked, signs with a local Solana keypair, then reports the signature to the
 * desk so the receipt is verified on chain and the fill is graded against its
 * 1-second candle.
 *
 *   node clean-fill.mjs --mint <mint> --usd 12 --side buy
 *   node clean-fill.mjs --mint <mint> --usd 12 --side buy --dry
 *
 * Env: SOLANA_KEYPAIR (base58 or JSON array), SOLANA_RPC, DESK (default https://corvoflash.xyz)
 */
const path = require("path");
const NM = process.env.MODULES_DIR || path.resolve(__dirname, "..", "node_modules");
const { Connection, Keypair, VersionedTransaction, LAMPORTS_PER_SOL, PublicKey } = require(path.join(NM, "@solana/web3.js"));
const bs58 = require(path.join(NM, "bs58")).default || require(path.join(NM, "bs58"));

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf("--" + name);
  return i >= 0 ? args[i + 1] : fallback;
};
const flag = (name) => args.includes("--" + name);

const MINT = arg("mint");
const USD = Number(arg("usd", "12"));
const SIDE = arg("side", "buy");
const DRY = flag("dry");
const DESK = arg("desk", "https://corvoflash.xyz");
const RPC = process.env.SOLANA_RPC || "https://api.mainnet-beta.solana.com";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL = "So11111111111111111111111111111111111111112";

if (!MINT) {
  console.error("need --mint <token mint>");
  process.exit(1);
}
if (!process.env.SOLANA_KEYPAIR) {
  console.error("need SOLANA_KEYPAIR (base58 or JSON array)");
  process.exit(1);
}

async function loadKeypair() {
  const raw = process.env.SOLANA_KEYPAIR.trim();
  if (raw.startsWith("[")) return await Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
  return await Keypair.fromSecretKey(bs58.decode(raw));
}

async function jup(pathname, init) {
  const res = await fetch("https://lite-api.jup.ag" + pathname, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`jupiter ${pathname} ${res.status} ${JSON.stringify(body).slice(0, 160)}`);
  return body;
}

(async () => {
  const kp = await loadKeypair();
  const conn = new Connection(RPC, { commitment: "confirmed" });
  const wallet = kp.publicKey.toBase58();
  // v3 returns BigInt balances
  const sol = Number(await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
  console.log(`wallet ${wallet}  ${sol.toFixed(4)} SOL  rpc ${new URL(RPC).host}`);

  const inputMint = SIDE === "buy" ? SOL : MINT;
  const outputMint = SIDE === "buy" ? MINT : SOL;

  if (SIDE === "buy") {
    const lamports = Math.floor((USD / Math.max(sol, 0.0001)) * 0 + 0);
    // spend a dollar amount of SOL: convert with the live SOL price from the quote itself
    const probe = await jup(`/swap/v1/quote?inputMint=${SOL}&outputMint=${USDC}&amount=1000000000&slippageBps=50`);
    const solUsd = Number(probe.outAmount) / 1e6; // 1 SOL in, USDC out (6dp)
    const amount = Math.floor((USD / solUsd) * LAMPORTS_PER_SOL);
    console.log(`SOL price ~$${solUsd.toFixed(2)}  spending ${(amount / LAMPORTS_PER_SOL).toFixed(4)} SOL for $${USD}`);
    if (!DRY && amount > Number(await conn.getBalance(kp.publicKey)) - 10_000_000) throw new Error("not enough SOL for the swap plus fees");
    await runQuote(inputMint, outputMint, amount);
  } else {
    const bal = Number(await conn.getBalance(kp.publicKey));
    if (bal < 5_000_000) throw new Error("need a little SOL for fees");
    const tokenAccts = await conn.getParsedTokenAccountsByOwner(kp.publicKey, { mint: new PublicKey(MINT) });
    const ui = tokenAccts.value.reduce((a, v) => a + (v.account.data.parsed.info.tokenAmount.uiAmount || 0), 0);
    if (ui <= 0) throw new Error("no balance of that mint");
    const amount = tokenAccts.value
      .map((v) => v.account.data.parsed.info.tokenAmount)
      .filter((t) => t.uiAmount > 0)
      .reduce((a, t) => a + Number(t.amount), 0);
    console.log(`selling ${ui} units`);
    await runQuote(inputMint, outputMint, amount);
  }

  async function runQuote(inputMint, outputMint, amount) {
    const q = await jup(`/swap/v1/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&slippageBps=150`);
    const inUsd = await usdOf(inputMint, amount);
    console.log(`quote in $${inUsd.toFixed(2)} out ${q.outAmount} via ${q.routePlan?.map((r) => r.swapInfo.label).join(" + ") || "jupiter"}`);
    if (inUsd < 8) console.log("  warning: under $8, the proof reads small");

    const swap = await jup("/swap/v1/swap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        quoteResponse: q,
        userPublicKey: wallet,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: "auto",
      }),
    });
    // Jupiter hands back base64, not base58
    const tx = VersionedTransaction.deserialize(Uint8Array.from(Buffer.from(swap.swapTransaction, "base64")));
    // web3.js v3 signs asynchronously
    await tx.sign([kp]);
    const sig = bs58.encode(tx.signatures[0]);
    console.log("signed", sig);

    if (DRY) {
      console.log("dry run, not sending");
      return;
    }
    const raw = bs58.encode(tx.serialize());
    const sent = await conn.sendRawTransaction(Uint8Array.from(bs58.decode(raw)), { skipPreflight: false, maxRetries: 3 });
    console.log("sent", sent);
    const conf = await conn.confirmTransaction(sent, "confirmed");
    if (conf.value.err) throw new Error("swap failed on chain: " + JSON.stringify(conf.value.err));
    console.log("confirmed", sent);

    // report to the desk so the receipt is verified and the order recorded
    const orderRes = await fetch(DESK + "/api/flash/order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        venue: "jupiter",
        targetAsset: MINT,
        contraAsset: SOL,
        symbol: arg("symbol", "TOKEN"),
        side: SIDE,
        qtyAtomic: String(q.inAmount),
        funderAddress: wallet,
        sizeUsd: Number(inUsd.toFixed(2)),
        txSignature: sent,
      }),
    });
    const order = await orderRes.json().catch(() => null);
    console.log("desk order:", orderRes.status, order?.order?.status || order?.error);

    // grade it against the candle the fill landed in
    const pool = q.routePlan?.[0]?.swapInfo?.ammKey;
    if (pool) {
      const g = await fetch(
        `${DESK}/api/grade?pool=${pool}&sig=${sent}&paid=${(inUsd / Number(q.outAmount) * (outputMint === MINT ? 1 : 1)).toFixed(10)}`
      );
      const gj = await g.json().catch(() => null);
      console.log("grade:", g.status, gj?.graded ? `${gj.graded.grade} ${gj.graded.bps} bps` : gj?.error || "");
    }
  }

  async function usdOf(mint, amount) {
    try {
      if (mint === USDC) return amount / 1e6;
      const p = await jup(`/swap/v1/quote?inputMint=${mint}&outputMint=${USDC}&amount=${amount}&slippageBps=50`);
      return Number(p.outAmount) / 1e6;
    } catch {
      return USD;
    }
  }
})().catch((e) => {
  console.error("FAILED", e.message);
  process.exit(1);
});
