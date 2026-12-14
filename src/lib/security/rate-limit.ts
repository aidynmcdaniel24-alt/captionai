import "server-only";
import { NextResponse } from "next/server";
import { ADMIN_EVENTS, logAdminEventAsync } from "@/lib/admin-log";

/**
 * In-memory sliding-window rate limiter.
 *
 * Keys live in a single Map shared by the Node.js process. On Vercel each
 * serverless instance keeps its own counters, so the practical limit is
 * "per-instance per-window". That is intentional for a free-tier setup —
 * users that want strict global limits can layer Upstash Redis on top of
 * this helper later without touching call sites.
 */

type Bucket = { count: number; resetAt: number };

const store = new Map<string, Bucket>();

let insertsSinceCleanup = 0;
function sweep(now: number) {
  insertsSinceCleanup++;
  if (insertsSinceCleanup < 1024) return;
  insertsSinceCleanup = 0;
  for (const [key, value] of store) {
    if (value.resetAt <= now) store.delete(key);
  }
}

export type RateLimitOptions = {
  /** Maximum requests per window. */
  max: number;
  /** Window length in milliseconds. */
  windowMs: number;
};

export type RateLimitResult =
  | { ok: true; remaining: number; resetAt: number }
  | { ok: false; remaining: 0; resetAt: number; retryAfter: number };

export function checkRateLimit(
  key: string,
  opts: RateLimitOptions
): RateLimitResult {
  const now = Date.now();
  const existing = store.get(key);

  if (!existing || existing.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + opts.windowMs });
    sweep(now);
    return { ok: true, remaining: opts.max - 1, resetAt: now + opts.windowMs };
  }

  if (existing.count >= opts.max) {
    return {
      ok: false,
      remaining: 0,
      resetAt: existing.resetAt,
      retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return {
    ok: true,
    remaining: opts.max - existing.count,
    resetAt: existing.resetAt,
  };
}

export function rateLimitResponse(
  result: Extract<RateLimitResult, { ok: false }>,
  message = "Too many requests. Please slow down."
): NextResponse {
  return NextResponse.json(
    { error: message },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfter),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
      },
    }
  );
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  return "unknown";
}

/**
 * Pre-built rate-limit policies for the limits requested in the
 * security review. Always go through these so all call sites stay
 * consistent.
 */
export const RATE_LIMITS = {
  captionGenerate: { max: 10, windowMs: 60_000 } satisfies RateLimitOptions,
  auth: { max: 5, windowMs: 60_000 } satisfies RateLimitOptions,
  contact: { max: 3, windowMs: 60 * 60_000 } satisfies RateLimitOptions,
  affiliateClick: { max: 50, windowMs: 60 * 60_000 } satisfies RateLimitOptions,
  generalApi: { max: 100, windowMs: 60_000 } satisfies RateLimitOptions,
  demo: { max: 12, windowMs: 60 * 60_000 } satisfies RateLimitOptions,
  adminApi: { max: 100, windowMs: 60_000 } satisfies RateLimitOptions,
  publicRead: { max: 60, windowMs: 60_000 } satisfies RateLimitOptions,
} as const;

/**
 * One-shot helper: enforce a limit and return a 429 response if exceeded,
 * otherwise return null and let the caller continue.
 */
export function enforceRateLimit(
  scope: string,
  identifier: string,
  options: RateLimitOptions,
  message?: string
): NextResponse | null {
  const result = checkRateLimit(`${scope}:${identifier}`, options);
  if (!result.ok) {
    logAdminEventAsync("warn", ADMIN_EVENTS.RATE_LIMIT_HIT, {
      route: scope,
      identifier,
      retryAfter: result.retryAfter,
    });
    return rateLimitResponse(result, message);
  }
  return null;
}

/**
 * Durable version of `enforceRateLimit`: the counter lives in Postgres
 * (`rate_limit_hit` RPC), so limits survive Vercel cold starts and are shared
 * across every serverless instance. Use it for the expensive AI routes.
 *
 * If the database call fails we fall back to the in-memory limiter rather
 * than blocking the user (fail-open to the old behavior, logged).
 */
export async function enforceDurableRateLimit(
  scope: string,
  identifier: string,
  options: RateLimitOptions,
  message?: string
): Promise<NextResponse | null> {
  const key = `${scope}:${identifier}`;
  try {
    const { supabaseServer } = await import("@/lib/supabase/server");
    const { data, error } = await supabaseServer.rpc("rate_limit_hit", {
      p_key: key,
      p_window_seconds: Math.max(1, Math.round(options.windowMs / 1000)),
      p_max: options.max,
    });
    if (error) throw error;
    const row = (Array.isArray(data) ? data[0] : data) as
      | { allowed?: boolean; retry_after?: number }
      | null
      | undefined;
    if (!row || typeof row.allowed !== "boolean") {
      throw new Error("rate_limit_hit returned no row");
    }
    if (row.allowed) return null;

    const retryAfter = Math.max(1, Number(row.retry_after) || 1);
    logAdminEventAsync("warn", ADMIN_EVENTS.RATE_LIMIT_HIT, {
      route: scope,
      identifier,
      retryAfter,
      durable: true,
    });
    return rateLimitResponse(
      {
        ok: false,
        remaining: 0,
        resetAt: Date.now() + retryAfter * 1000,
        retryAfter,
      },
      message
    );
  } catch (err) {
    console.warn(
      "[rate-limit] durable limiter unavailable, using in-memory fallback:",
      err instanceof Error ? err.message : String(err)
    );
    return enforceRateLimit(scope, identifier, options, message);
  }
}
