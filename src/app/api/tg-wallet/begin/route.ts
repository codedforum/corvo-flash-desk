import { NextRequest, NextResponse } from "next/server";
import { withApiGuard } from "@/lib/api-handler";
import { getConfig } from "@/lib/config";
import { createDirectTgSession, resolveBotUsername } from "@/lib/tg-pending";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return withApiGuard(request, async () => {
    const cfg = getConfig();

    // Fail closed when this app has no bot token. Do not fall through to another
    // product's auth service, which would surface a non-Corvo bot.
    if (!cfg.TG_BOT_TOKEN) {
      return NextResponse.json(
        {
          error: "Telegram authentication is not configured on this server.",
          code: "TG_AUTH_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }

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
  });
}
