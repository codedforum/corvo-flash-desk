import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Unknown API paths answer in JSON instead of the HTML 404 page.
function notFound() {
  return NextResponse.json(
    { error: "NOT_FOUND", message: "Unknown API route" },
    { status: 404, headers: { "Cache-Control": "no-store" } }
  );
}

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
