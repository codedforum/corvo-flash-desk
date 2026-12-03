import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { getConfig } from "@/lib/config";
import { createDirectTgSession, resolveBotUsername } from "@/lib/tg-pending";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return withApiGuard(request, async () => {
    const cfg = getConfig();

    if (cfg.TG_BOT_TOKEN) {
      const bot = await resolveBotUsername(
        cfg.TG_BOT_TOKEN,
        cfg.TG_BOT_USERNAME || "CorvoFlashBot"
      );
      const sess = createDirectTgSession(120_000);
      return NextResponse.json({
        ok: true,
        mode: "direct-bot",
        code: sess.code,
        secret: sess.secret,
        expiresAt: sess.expiresAt,
        bot,
        url: `https://t.me/${bot}?start=cf_${sess.code}`,
      });
    }

    const base = cfg.CORVO_AUTH_BASE.replace(/\/+$/, "");

    try {
      const upstream = await fetch(`${base}/api/auth/tg/begin`, {
        method: "POST",
        headers: {
          "User-Agent": request.headers.get("user-agent") || "CorvoFlashWeb",
          "X-Forwarded-For": request.headers.get("x-forwarded-for") || "",
        },
        cache: "no-store",
      });
      const json = (await upstream.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        secret?: string;
        expires_at?: number;
        bot?: string;
        url?: string;
        error?: string;
      };

      if (!upstream.ok || !json.ok || !json.code || !json.secret || !json.url) {
        return NextResponse.json(
          { error: json.error || "Telegram web login service is currently unavailable." },
          { status: upstream.status >= 400 ? upstream.status : 503 }
        );
      }

      return NextResponse.json({
        ok: true,
        mode: "bridge",
        code: json.code,
        secret: json.secret,
        expiresAt: json.expires_at,
        bot: json.bot,
        url: json.url,
      });
    } catch {
      return NextResponse.json(
        { error: "Could not reach Telegram auth service." },
        { status: 503 }
      );
    }
  });
}
