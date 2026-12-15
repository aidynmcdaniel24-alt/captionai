import "server-only";

import { NextResponse } from "next/server";
import { hasUnlimitedTokens } from "@/lib/admin";
import { logAdminEvent } from "@/lib/admin-log";
import { safeErrorMessage } from "@/lib/security/api-guard";
import { supabaseServer } from "@/lib/supabase/server";
import {
  dailyTokenLimitForPlan,
  TOKEN_COSTS,
} from "@/lib/tokens-shared";

/**
 * The token system replaces the old "captions per day" limit. Each plan gets
 * a daily allowance shared across every AI-powered tool:
 *   - Free   : 200 tokens/day
 *   - Pro    : 1000 tokens/day
 *   - Annual : 5000 tokens/day (fair-use cap)
 * Admin accounts always bypass the cap regardless of plan.
 *
 * The `usage` table's `count` column is reused as "tokens spent today".
 * Old rows simply look like very small balances after the migration —
 * no destructive change required.
 */

export type Plan = "free" | "pro" | "annual";

export {
  FREE_DAILY_TOKENS,
  PRO_DAILY_TOKENS,
  LOW_TOKEN_WARNING_THRESHOLD,
  PRO_LOW_TOKEN_WARNING_THRESHOLD,
  TOKEN_COSTS,
  dailyTokenLimitForPlan,
  lowTokenWarningThreshold,
} from "@/lib/tokens-shared";

export type TokenCostKey = keyof typeof TOKEN_COSTS;

export function todayDateString(): string {
  return new Date().toISOString().split("T")[0]!;
}

export async function getPlan(userId: string): Promise<Plan> {
  const { data } = await supabaseServer
    .from("subscriptions")
    .select("plan")
    .eq("user_id", userId)
    .maybeSingle();
  if (data?.plan === "annual") return "annual";
  if (data?.plan === "pro") return "pro";
  return "free";
}

export type TokenUsage = {
  plan: Plan;
  tokensUsed: number;
  tokensLimit: number | null;
  tokensRemaining: number | null;
  date: string;
};

/** Read the current daily token usage for a user. Pro users get a `null` limit. */
export async function getTokenUsage(
  userId: string,
  knownPlan?: Plan
): Promise<TokenUsage> {
  const date = todayDateString();
  const plan = knownPlan ?? (await getPlan(userId));
  const { data } = await supabaseServer
    .from("usage")
    .select("count")
    .eq("user_id", userId)
    .eq("date", date)
    .maybeSingle();

  const tokensUsed = Math.max(0, data?.count ?? 0);
  const unlimited = hasUnlimitedTokens(userId);
  const tokensLimit = unlimited ? null : dailyTokenLimitForPlan(plan);
  const tokensRemaining =
    tokensLimit === null ? null : Math.max(0, tokensLimit - tokensUsed);

  return { plan, tokensUsed, tokensLimit, tokensRemaining, date };
}

/**
 * Returns the timestamp at which the user's free tokens reset (midnight
 * UTC of the next day). Useful for the upgrade-popup countdown.
 */
export function nextResetIso(): string {
  const tomorrow = new Date();
  tomorrow.setUTCHours(24, 0, 0, 0);
  return tomorrow.toISOString();
}

type SpendOk = {
  ok: true;
  plan: Plan;
  tokensUsed: number;
  tokensLimit: number | null;
  tokensRemaining: number | null;
  date: string;
  cost: number;
};

type SpendErr = {
  ok: false;
  response: NextResponse;
};

export type SpendTokensResult = SpendOk | SpendErr;

/**
 * Atomically (best-effort) verify that a user can afford a feature, then
 * record the spend. Free (200/day) and Pro (1000/day) users that would
 * exceed their daily limit get a structured 402 response that the client
 * uses to render the upgrade modal (Pro upsell for Free, Annual upsell for
 * Pro). Annual users are uncapped, but we still record the spend.
 */
export async function spendTokens(
  userId: string,
  cost: number,
  scope: string
): Promise<SpendTokensResult> {
  if (cost <= 0 || hasUnlimitedTokens(userId)) {
    const usage = await getTokenUsage(userId);
    return {
      ok: true,
      plan: usage.plan,
      tokensUsed: usage.tokensUsed,
      tokensLimit: usage.tokensLimit,
      tokensRemaining: usage.tokensRemaining,
      date: usage.date,
      cost: 0,
    };
  }

  const plan = await getPlan(userId);
  const date = todayDateString();

  const limit = dailyTokenLimitForPlan(plan);

  // Check-and-spend in ONE database statement (see spend_tokens in
  // supabase/rate_limits_and_atomic_tokens.sql). The old read-then-write let
  // two simultaneous requests both pass the limit check.
  const { data: newCount, error: spendErr } = await supabaseServer.rpc("spend_tokens", {
    p_user_id: userId,
    p_date: date,
    p_cost: cost,
    p_limit: limit,
  });

  if (spendErr) {
    console.error("[tokens] spend_tokens failed:", spendErr.message);
    await logAdminEvent("error", "tokens write failed", {
      userId,
      scope,
      details: spendErr.message,
    });
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "Could not update your token balance. Please try again in a moment.",
          stage: "tokens-write",
          details: safeErrorMessage(spendErr, "Token update failed."),
        },
        { status: 500 }
      ),
    };
  }

  if (newCount === null || newCount === undefined) {
    // Over the daily limit — nothing was spent. Read the balance for the paywall UI.
    const { data: usageRow } = await supabaseServer
      .from("usage")
      .select("count")
      .eq("user_id", userId)
      .eq("date", date)
      .maybeSingle();
    const tokensUsedNow = Math.max(0, usageRow?.count ?? 0);
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "Daily token limit reached.",
          paywall: true,
          plan,
          cost,
          tokensUsed: tokensUsedNow,
          tokensLimit: limit,
          tokensRemaining: limit === null ? null : Math.max(0, limit - tokensUsedNow),
          resetAt: nextResetIso(),
        },
        { status: 402 }
      ),
    };
  }

  const tokensUsedAfter = Math.max(0, Number(newCount) || 0);
  const tokensLimit = limit;
  const tokensRemaining =
    tokensLimit === null ? null : Math.max(0, tokensLimit - tokensUsedAfter);

  return {
    ok: true,
    plan,
    tokensUsed: tokensUsedAfter,
    tokensLimit,
    tokensRemaining,
    date,
    cost,
  };
}

/**
 * Give tokens back when the AI call fails after we charged for it, so people
 * never pay for an error. Best-effort: a failed refund is logged, not thrown.
 */
export async function refundTokens(userId: string, spend: SpendTokensResult): Promise<void> {
  if (!spend.ok || spend.cost <= 0) return;
  const { error } = await supabaseServer.rpc("refund_tokens", {
    p_user_id: userId,
    p_date: spend.date,
    p_cost: spend.cost,
  });
  if (error) console.error("[tokens] refund_tokens failed:", error.message);
}

/**
 * Build the JSON shape that the dashboard expects whenever an AI route
 * returns a successful response. Keeps every call site consistent.
 */
export function tokenInfoPayload(spend: SpendOk) {
  return {
    plan: spend.plan,
    tokensUsed: spend.tokensUsed,
    tokensLimit: spend.tokensLimit,
    tokensRemaining: spend.tokensRemaining,
    date: spend.date,
    cost: spend.cost,
  };
}
