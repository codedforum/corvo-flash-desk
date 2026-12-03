import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withApiGuard } from "@/lib/api-handler";
import { getConfig } from "@/lib/config";
import { getOrProvisionTelegramWallet } from "@/lib/tg-auth";
import { pollDirectTgSession } from "@/lib/tg-pending";

export const dynamic = "force-dynamic";

const PollSchema = z.object({
  code: z.string().regex(/^[A-Z2-7]{12}$/),
  secret: z.string().min(16).max(128),
});

function decodeJwtPayload(token: string): { sub?: string; name?: string } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const raw = Buffer.from(parts[1], "base64url").toString("utf8");
    return JSON.parse(raw) as { sub?: string; name?: string };
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  return withApiGuard(request, async () => {
    const raw = await request.json().catch(() => ({}));
    const parsed = PollSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ status: "expired" }, { status: 400 });
    }

    const cfg = getConfig();

    if (cfg.TG_BOT_TOKEN) {
      const direct = await pollDirectTgSession(
        cfg.TG_BOT_TOKEN,
        parsed.data.code,
        parsed.data.secret
      );
      if (direct.status !== "ok") {
        return NextResponse.json({ status: direct.status });
      }
      const wallet = getOrProvisionTelegramWallet(direct.user);
      return NextResponse.json({
        status: "ok",
        ok: true,
        address: wallet.address,
        tgUserId: wallet.tgUserId,
        username: wallet.username,
        created: wallet.created,
        binding: "1-wallet-per-tg-user",
      });
    }

    const base = cfg.CORVO_AUTH_BASE.replace(/\/+$/, "");

    try {
      const upstream = await fetch(`${base}/api/auth/tg/poll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
        cache: "no-store",
      });
      const json = (await upstream.json().catch(() => ({}))) as {
        status?: string;
        token?: string;
        error?: string;
      };

      if (json.status !== "ok" || !json.token) {
        return NextResponse.json({ status: json.status || "pending" });
      }

      const claims = decodeJwtPayload(json.token);
      const sub = String(claims?.sub || "").trim();
      if (!sub) {
        return NextResponse.json(
          { status: "error", error: "Confirmed session missing user subject." },
          { status: 500 }
        );
      }

      const tgUserId = sub.startsWith("tg:") ? sub.slice(3) : sub;
      const handleRaw = typeof claims?.name === "string" ? claims.name.trim() : null;
      const username = handleRaw ? handleRaw.replace(/^@/, "") : null;

      const wallet = getOrProvisionTelegramWallet({
        tgUserId,
        username,
        firstName: username,
        authDate: Math.floor(Date.now() / 1000),
      });

      return NextResponse.json({
        status: "ok",
        ok: true,
        address: wallet.address,
        tgUserId: wallet.tgUserId,
        username: wallet.username,
        created: wallet.created,
        binding: "1-wallet-per-tg-user",
      });
    } catch {
      return NextResponse.json({ status: "pending" });
    }
  });
}
