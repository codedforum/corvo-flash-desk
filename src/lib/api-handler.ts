import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { UpstreamApiError } from "./coingecko";
import { enforceRateLimit } from "./rate-limit";

export function searchParamsToObject(url: URL): Record<string, string> {
  const obj: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    obj[key] = value;
  });
  return obj;
}

export async function withApiGuard(
  request: NextRequest,
  handler: (rateHeaders: Record<string, string>) => Promise<NextResponse>
): Promise<NextResponse> {
  const { headers: rateHeaders, blockedResponse } = enforceRateLimit(request);
  if (blockedResponse) {
    return blockedResponse;
  }

  try {
    const response = await handler(rateHeaders);
    for (const [k, v] of Object.entries(rateHeaders)) {
      response.headers.set(k, v);
    }
    if (!response.headers.has("Cache-Control")) {
      response.headers.set("Cache-Control", "private, no-store");
    }
    return response;
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        {
          error: "VALIDATION_ERROR",
          message: "Invalid request parameters",
          issues: err.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        },
        { status: 400, headers: rateHeaders }
      );
    }

    if (err instanceof UpstreamApiError) {
      const status = err.status === 404 ? 404 : err.status === 429 ? 503 : 502;
      return NextResponse.json(
        {
          error: "UPSTREAM_ERROR",
          source: err.source,
          message: status === 404 ? "Resource not found" : "Upstream market feed unavailable",
        },
        { status, headers: rateHeaders }
      );
    }

    console.error("[withApiGuard]", request.nextUrl.pathname, err);
    return NextResponse.json(
      {
        error: "INTERNAL_ERROR",
        message: "Unexpected server error while processing request",
      },
      { status: 500, headers: rateHeaders }
    );
  }
}
