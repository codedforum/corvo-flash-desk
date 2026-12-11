import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const ACTION_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding",
  "X-Action-Version": "2.1.3",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
  "Cache-Control": "public, max-age=300",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: ACTION_HEADERS });
}

export async function GET() {
  return NextResponse.json(
    {
      rules: [
        { pathPattern: "/trade", apiPath: "/api/actions/gate" },
        { pathPattern: "/trade/**", apiPath: "/api/actions/gate" },
        { pathPattern: "/api/actions/gate/**", apiPath: "/api/actions/gate/**" },
      ],
    },
    { status: 200, headers: ACTION_HEADERS }
  );
}
