/**
 * Best-effort in-memory fixed-window rate limiter.
 *
 * State is per-process / per-isolate: on serverless hosts each instance has
 * its own counters, so this blunts casual abuse and ledger spam but is not a
 * distributed quota. A shared store (KV/Redis) would be needed for a hard
 * global limit; that is intentionally out of scope for the free demo path.
 */

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAtMs: number;
}

interface Bucket {
  count: number;
  windowStartMs: number;
}

const MAX_BUCKETS = 10_000;
const buckets = new Map<string, Bucket>();

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number = Date.now()
): RateLimitResult {
  const existing = buckets.get(key);
  if (!existing || nowMs - existing.windowStartMs >= windowMs) {
    if (buckets.size >= MAX_BUCKETS) {
      // Prune expired windows first; if still full, drop the oldest entry so
      // memory stays bounded under IP-rotation abuse.
      for (const [k, v] of buckets) {
        if (nowMs - v.windowStartMs >= windowMs) buckets.delete(k);
      }
      if (buckets.size >= MAX_BUCKETS) {
        const oldest = buckets.keys().next().value;
        if (oldest !== undefined) buckets.delete(oldest);
      }
    }
    buckets.set(key, { count: 1, windowStartMs: nowMs });
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - 1),
      retryAfterSeconds: 0,
      resetAtMs: nowMs + windowMs,
    };
  }

  const resetAtMs = existing.windowStartMs + windowMs;
  if (existing.count >= limit) {
    return {
      allowed: false,
      limit,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000)),
      resetAtMs,
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds: 0,
    resetAtMs,
  };
}

/** Client identity for rate limiting; never trust these headers for auth. */
export function clientKeyFromHeaders(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp.slice(0, 64);
  return "unknown";
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.resetAtMs / 1000)),
  };
  if (!result.allowed) headers["Retry-After"] = String(result.retryAfterSeconds);
  return headers;
}

/** Test-only reset so suites do not leak counters between cases. */
export function resetRateLimitsForTests(): void {
  buckets.clear();
}
