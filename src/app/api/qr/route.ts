import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { withApiGuard } from "@/lib/api-handler";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return withApiGuard(request, async () => {
    const address = request.nextUrl.searchParams.get("address")?.trim() || "";
    const text = request.nextUrl.searchParams.get("text")?.trim() || "";

    let payload = "";
    if (address && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
      payload = `solana:${address}`;
    } else if (text && /^https:\/\/t\.me\/[A-Za-z0-9_]{3,64}\?start=login_[A-Z0-9]{6,24}$/.test(text)) {
      payload = text;
    } else {
      return NextResponse.json(
        { error: "Valid Solana address or Telegram login URL required." },
        { status: 400 }
      );
    }

    const svg = await QRCode.toString(payload, {
      type: "svg",
      margin: 2,
      width: 220,
      color: {
        dark: "#f4f5f7",
        light: "#0b0f16",
      },
    });

    return new NextResponse(svg, {
      status: 200,
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
      },
    });
  });
}
