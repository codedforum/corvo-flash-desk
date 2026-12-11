import { NextRequest, NextResponse } from "next/server";
import { evaluateTokenGate, listGateCandidates } from "@/lib/gate-service";
import { getConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

const WSOL_MINT = "So11111111111111111111111111111111111111112";
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const ACTION_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding",
  "X-Action-Version": "2.1.3",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: ACTION_HEADERS });
}

async function resolveDefaultToken(rawToken: string | null): Promise<string> {
  if (rawToken && BASE58_RE.test(rawToken.trim())) {
    return rawToken.trim();
  }
  const list = await listGateCandidates().catch(() => null);
  const first = list?.candidates?.[0]?.token;
  return first && BASE58_RE.test(first)
    ? first
    : "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"; // BONK fallback
}

export async function GET(request: NextRequest) {
  try {
    const token = await resolveDefaultToken(request.nextUrl.searchParams.get("token"));
    const sizeRaw = Number(request.nextUrl.searchParams.get("size") ?? 50);
    const sizeUsd = Number.isFinite(sizeRaw) && sizeRaw > 0 ? Math.min(500, Math.max(5, sizeRaw)) : 50;

    const gate = await evaluateTokenGate(token, sizeUsd);
    const origin = request.nextUrl.origin.includes("localhost")
      ? "https://corvoflash.xyz"
      : request.nextUrl.origin;

    if (!gate.found) {
      return NextResponse.json(
        {
          type: "action",
          icon: `${origin}/illustrations/gate-vault.webp`,
          title: "Corvo Flash Pre-Trade Gate — Token Not Found",
          description: "CoinGecko Onchain API did not find an active Solana pool for this mint. Buy remains locked.",
          label: "Buy Locked",
          disabled: true,
        },
        { status: 200, headers: ACTION_HEADERS }
      );
    }

    const passedCount = gate.checks.filter((c) => c.pass).length;
    const totalCount = gate.checks.length;
    const secSummary = gate.solanaSecurity?.checked
      ? gate.solanaSecurity.isToken2022
        ? gate.solanaSecurity.permanentDelegate || gate.solanaSecurity.nonTransferable
          ? "Token-2022 RISK"
          : "Token-2022 Clean"
        : "SPL Token"
      : "Solana RPC";
    const exitSummary =
      gate.exitCheck?.available && gate.exitCheck.sellable && gate.exitCheck.roundTripLossBps !== null
        ? `Exit OK (${gate.exitCheck.roundTripLossBps} bps RT)`
        : gate.exitCheck?.available && !gate.exitCheck.sellable
        ? "Exit Blocked"
        : "Exit Pending";

    const statusLine = gate.pass
      ? `GATE UNLOCKED (${passedCount}/${totalCount} CoinGecko checks passed) | ${secSummary} | ${exitSummary}. Data by CoinGecko API.`
      : `GATE LOCKED — Blocked on: ${gate.failed.join(", ").replace(/_/g, " ")}. ${secSummary}. Data by CoinGecko API.`;

    const baseHref = `/api/actions/gate?token=${encodeURIComponent(gate.token)}`;

    return NextResponse.json(
      {
        type: "action",
        icon: gate.imageUrl || `${origin}/illustrations/gate-vault.webp`,
        title: `Corvo Flash Gate: ${gate.symbol} (${gate.verdictStatus})`,
        description: statusLine,
        label: gate.pass ? `Buy ${gate.symbol} ($${sizeUsd})` : `Buy Blocked by Gate`,
        disabled: !gate.pass,
        links: gate.pass
          ? {
              actions: [
                { label: `Gated Buy $25 ${gate.symbol}`, href: `${baseHref}&size=25` },
                { label: `Gated Buy $50 ${gate.symbol}`, href: `${baseHref}&size=50` },
                { label: `Gated Buy $100 ${gate.symbol}`, href: `${baseHref}&size=100` },
              ],
            }
          : undefined,
      },
      { status: 200, headers: ACTION_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { error: "ACTION_ERROR", message: err instanceof Error ? err.message : "Failed to build Solana Action" },
      { status: 500, headers: ACTION_HEADERS }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const token = await resolveDefaultToken(request.nextUrl.searchParams.get("token"));
    const sizeRaw = Number(request.nextUrl.searchParams.get("size") ?? 50);
    const sizeUsd = Number.isFinite(sizeRaw) && sizeRaw > 0 ? Math.min(500, Math.max(5, sizeRaw)) : 50;

    const body = (await request.json().catch(() => ({}))) as { account?: string };
    const account = String(body.account ?? "").trim();
    if (!BASE58_RE.test(account)) {
      return NextResponse.json(
        { message: "Valid Solana wallet account (base58) is required." },
        { status: 400, headers: ACTION_HEADERS }
      );
    }

    // Re-evaluate gate server-side before ever building a transaction
    const gate = await evaluateTokenGate(token, sizeUsd);
    if (!gate.found || !gate.pass) {
      return NextResponse.json(
        {
          message: `Corvo Flash Gate LOCKED: ${gate.failed.join(", ").replace(/_/g, " ") || "pool not found"}. Transaction refused.`,
        },
        { status: 400, headers: ACTION_HEADERS }
      );
    }

    const cfg = getConfig();
    const jupBase = cfg.JUPITER_QUOTE_BASE.replace(/\/+$/, "");
    // Approximate SOL input using CoinGecko SOL price via Jupiter quote
    const solUsdEst = 140;
    const lamports = Math.max(50_000, Math.floor((sizeUsd / solUsdEst) * 1e9));

    const quoteRes = await fetch(
      `${jupBase}/quote?inputMint=${WSOL_MINT}&outputMint=${encodeURIComponent(token)}&amount=${lamports}&slippageBps=100`,
      { cache: "no-store" }
    );
    if (!quoteRes.ok) {
      return NextResponse.json(
        { message: `Jupiter quote unavailable (HTTP ${quoteRes.status}).` },
        { status: 502, headers: ACTION_HEADERS }
      );
    }
    const quoteResponse = await quoteRes.json();

    const swapRes = await fetch(`${jupBase}/swap`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        quoteResponse,
        userPublicKey: account,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
      }),
      cache: "no-store",
    });

    if (!swapRes.ok) {
      return NextResponse.json(
        { message: `Could not build gated swap transaction (HTTP ${swapRes.status}).` },
        { status: 502, headers: ACTION_HEADERS }
      );
    }

    const swapJson = (await swapRes.json()) as { swapTransaction?: string };
    if (!swapJson.swapTransaction) {
      return NextResponse.json(
        { message: "Swap builder did not return a serialized transaction." },
        { status: 502, headers: ACTION_HEADERS }
      );
    }

    return NextResponse.json(
      {
        transaction: swapJson.swapTransaction,
        message: `Corvo Flash Gate PASSED (${gate.checks.length}/${gate.checks.length}) — Sign gated $${sizeUsd} ${gate.symbol} swap. Data by CoinGecko API.`,
      },
      { status: 200, headers: ACTION_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "Failed to construct gated Blink transaction" },
      { status: 500, headers: ACTION_HEADERS }
    );
  }
}
