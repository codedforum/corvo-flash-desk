import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { getConfig } from "./config";

interface RateBucket {
  timestamps: number[];
}

const WINDOW_MS = 60_000;
const MAX_TRACKED_IPS = 5_000;

class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, RateBucket>();
  private lastPrune = Date.now();

  check(ip: string, limitPerMin: number): {
    allowed: boolean;
    limit: number;
    remaining: number;
    resetMs: number;
    retryAfterSec: number;
  } {
    const now = Date.now();
    const cutoff = now - WINDOW_MS;

    if (now - this.lastPrune > WINDOW_MS || this.buckets.size > MAX_TRACKED_IPS) {
      this.prune(cutoff);
      this.lastPrune = now;
    }

    const bucket = this.buckets.get(ip) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= limitPerMin) {
      const oldest = bucket.timestamps[0] ?? now;
      const resetMs = Math.max(1000, oldest + WINDOW_MS - now);
      this.buckets.set(ip, bucket);
      return {
        allowed: false,
        limit: limitPerMin,
        remaining: 0,
        resetMs,
        retryAfterSec: Math.ceil(resetMs / 1000),
      };
    }

    bucket.timestamps.push(now);
    this.buckets.set(ip, bucket);
    const oldest = bucket.timestamps[0] ?? now;
    const resetMs = Math.max(1000, oldest + WINDOW_MS - now);

    return {
      allowed: true,
      limit: limitPerMin,
      remaining: Math.max(0, limitPerMin - bucket.timestamps.length),
      resetMs,
      retryAfterSec: 0,
    };
  }

  private prune(cutoff: number): void {
    for (const [ip, bucket] of this.buckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
      if (bucket.timestamps.length === 0) {
        this.buckets.delete(ip);
      }
    }
  }
}

const globalForRateLimiter = globalThis as unknown as {
  __cgRateLimiter?: SlidingWindowRateLimiter;
};

const rateLimiter =
  globalForRateLimiter.__cgRateLimiter ??
  (globalForRateLimiter.__cgRateLimiter = new SlidingWindowRateLimiter());

// nginx sets X-Real-IP to $remote_addr and appends the peer to X-Forwarded-For,
// so only X-Real-IP or the last X-Forwarded-For hop can be trusted. The first hop is client supplied.
export function getClientIp(request: NextRequest): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded.split(",").map((h) => h.trim()).filter(Boolean);
    const last = hops[hops.length - 1];
    if (last) return last.slice(0, 64);
  }
  return "127.0.0.1";
}

export function enforceRateLimit(request: NextRequest): {
  headers: Record<string, string>;
  blockedResponse?: NextResponse;
} {
  const cfg = getConfig();
  const ip = getClientIp(request);
  const result = rateLimiter.check(ip, cfg.RATE_LIMIT_PER_MIN);

  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil((Date.now() + result.resetMs) / 1000)),
  };

  if (!result.allowed) {
    return {
      headers,
      blockedResponse: NextResponse.json(
        {
          error: "RATE_LIMIT_EXCEEDED",
          message: `Rate limit exceeded (${result.limit}/min). Retry in ${result.retryAfterSec}s.`,
        },
        {
          status: 429,
          headers: {
            ...headers,
            "Retry-After": String(result.retryAfterSec),
          },
        }
      ),
    };
  }

  return { headers };
}
