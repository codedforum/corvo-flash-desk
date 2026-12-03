import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withApiGuard } from "@/lib/api-handler";
import { getConfig } from "@/lib/config";
import {
  getOrProvisionTelegramWallet,
  verifyTelegramInitData,
  verifyTelegramLoginWidget,
} from "@/lib/tg-auth";

export const dynamic = "force-dynamic";

const TgWalletSchema = z.object({
  initData: z.string().min(10).optional(),
  widgetAuth: z
    .object({
      id: z.union([z.number(), z.string()]),
      first_name: z.string().optional(),
      last_name: z.string().optional(),
      username: z.string().optional(),
      photo_url: z.string().optional(),
      auth_date: z.union([z.number(), z.string()]),
      hash: z.string().min(64),
    })
    .optional(),
});

export async function POST(request: NextRequest) {
  return withApiGuard(request, async () => {
    const cfg = getConfig();
    if (!cfg.TG_BOT_TOKEN) {
      return NextResponse.json(
        {
          error: "Telegram authentication is not configured on this server.",
          code: "TG_AUTH_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const parsed = TgWalletSchema.safeParse(body);
    if (!parsed.success || (!parsed.data.initData && !parsed.data.widgetAuth)) {
      return NextResponse.json(
        {
          error: "Telegram HMAC initData, widget signature, or bot start confirmation is required.",
          code: "TG_INIT_DATA_REQUIRED",
        },
        { status: 401 }
      );
    }

    const verified = parsed.data.initData
      ? verifyTelegramInitData(parsed.data.initData, cfg.TG_BOT_TOKEN)
      : verifyTelegramLoginWidget(parsed.data.widgetAuth!, cfg.TG_BOT_TOKEN);

    if (!verified.ok) {
      return NextResponse.json(
        { error: verified.error, code: "TG_AUTH_INVALID" },
        { status: 401 }
      );
    }

    const wallet = getOrProvisionTelegramWallet(verified.user);
    return NextResponse.json({
      ok: true,
      address: wallet.address,
      tgUserId: wallet.tgUserId,
      username: wallet.username,
      created: wallet.created,
      binding: "1-wallet-per-tg-user",
    });
  });
}
