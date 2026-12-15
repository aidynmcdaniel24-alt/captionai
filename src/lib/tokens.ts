import "server-only";

import { NextResponse } from "next/server";
import { hasUnlimitedTokens } from "@/lib/admin";
import { logAdminEvent } from "@/lib/admin-log";
import { safeErrorMessage } from "@/lib/security/api-guard";
import { supabaseServer } from "@/lib/supabase/server";
import {
  dailyTokenLimitForPlan,
  planLimits,
  TOKEN_COSTS,
  type UsageSnapshot,
  type UsageWindowName,
} from "@/lib/tokens-shared";
import {
  isMissingUsageSchema,
  readUsageSnapshot,
  SESSION_MS,
  toSnapshot,
  WEEK_MS,
  type RawUsage,
} from "@/lib/usage";

/**
 * Token limits work like Claude's: every plan has a 5-hour session limit and
 * a weekly limit, shared across every AI tool (see PLAN_LIMITS). Bonus
 * credits are spent first. Admin accounts have no limits but their spend is
 * still logged for the usage breakdown.
 *
 * If the usage tables aren't installed yet (supabase/usage_limits.sql), the
 * old daily limit (`usage` table + spend_tokens) is used instead, so nothing
 * breaks before the migration runs.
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
  /** Used / limit / remaining of the binding window (session or week). */
  tokensUsed: number;
  tokensLimit: number | null;
  tokensRemaining: number | null;
  date: string;
  limitWindow: UsageWindowName | "day";
  resetAt: string | null;
  bonusBalance: number;
};

function usageFromSnapshot(s: UsageSnapshot): TokenUsage {
  const w = s[s.binding];
  return {
    plan: s.plan,
    tokensUsed: w.used,
    tokensLimit: w.limit,
    tokensRemaining: w.limit === null ? null : Math.max(0, w.limit - w.used),
    date: todayDateString(),
    limitWindow: s.binding,
    resetAt: w.resetsAt,
    bonusBalance: s.bonus.balance,
  };
}

/** Current usage for the header counter (binding window). */
export async function getTokenUsage(userId: string, knownPlan?: Plan): Promise<TokenUsage> {
  const plan = knownPlan ?? (await getPlan(userId));
  const unlimited = hasUnlimitedTokens(userId);
  const snapshot = await readUsageSnapshot(userId, plan, unlimited);
  if (snapshot) return usageFromSnapshot(snapshot);
  return legacyDailyUsage(userId, plan, unlimited);
}

async function legacyDailyUsage(userId: string, plan: Plan, unlimited: boolean): Promise<TokenUsage> {
  const date = todayDateString();
  const { data } = await supabaseServer
    .from("usage")
    .select("count")
    .eq("user_id", userId)
    .eq("date", date)
    .maybeSingle();
  const tokensUsed = Math.max(0, data?.count ?? 0);
  const tokensLimit = unlimited ? null : dailyTokenLimitForPlan(plan);
  return {
    plan,
    tokensUsed,
    tokensLimit,
    tokensRemaining: tokensLimit === null ? null : Math.max(0, tokensLimit - tokensUsed),
    date,
    limitWindow: "day",
    resetAt: nextResetIso(),
    bonusBalance: 0,
  };
}

/** Midnight UTC tomorrow (legacy daily limit). */
export function nextResetIso(): string {
  const tomorrow = new Date();
  tomorrow.setUTCHours(24, 0, 0, 0);
  return tomorrow.toISOString();
}

type SpendOk = TokenUsage & {
  ok: true;
  cost: number;
  /** token_events id, for refunds. Null on the legacy daily path. */
  eventId: number | null;
};

type SpendErr = {
  ok: false;
  response: NextResponse;
};

export type SpendTokensResult = SpendOk | SpendErr;

function spendFailed(userId: string, scope: string, message: string): SpendErr {
  console.error("[tokens] spend failed:", message);
  void logAdminEvent("error", "tokens write failed", { userId, scope, details: message });
  return {
    ok: false,
    response: NextResponse.json(
      {
        error: "Could not update your token balance. Please try again in a moment.",
        stage: "tokens-write",
      },
      { status: 500 }
    ),
  };
}

const WINDOW_COPY: Record<UsageWindowName, string> = {
  session: "You've hit your 5-hour limit.",
  week: "You've hit your weekly limit.",
};

/**
 * Check-and-spend in one database call. Over the limit → structured 402 the
 * dashboard turns into the upgrade popup (with the right reset time).
 */
export async function spendTokens(userId: string, cost: number, scope: string): Promise<SpendTokensResult> {
  const plan = await getPlan(userId);
  const unlimited = hasUnlimitedTokens(userId);

  if (cost <= 0) {
    const usage = await getTokenUsage(userId, plan);
    return { ok: true, ...usage, cost: 0, eventId: null };
  }

  const limits = planLimits(plan);
  const { data, error } = await supabaseServer.rpc("usage_spend", {
    p_user_id: userId,
    p_tool: scope,
    p_cost: cost,
    p_session_limit: unlimited ? null : limits.session,
    p_week_limit: unlimited ? null : limits.week,
    p_session_seconds: SESSION_MS / 1000,
    p_week_seconds: WEEK_MS / 1000,
  });

  if (error) {
    if (isMissingUsageSchema(error)) return legacySpend(userId, cost, scope, plan, unlimited);
    return spendFailed(userId, scope, error.message);
  }

  const result = data as RawUsage & {
    ok: boolean;
    blocked: UsageWindowName | null;
    event_id: number | null;
  };
  const snapshot = toSnapshot(result, plan, unlimited);

  if (!result.ok) {
    const name: UsageWindowName = result.blocked === "week" ? "week" : "session";
    const w = snapshot[name];
    const fallbackReset = new Date(Date.now() + (name === "week" ? WEEK_MS : SESSION_MS)).toISOString();
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: WINDOW_COPY[name],
          paywall: true,
          plan,
          cost,
          limitWindow: name,
          tokensUsed: w.used,
          tokensLimit: w.limit,
          tokensRemaining: w.limit === null ? null : Math.max(0, w.limit - w.used),
          resetAt: w.resetsAt ?? fallbackReset,
          bonusBalance: snapshot.bonus.balance,
        },
        { status: 402 }
      ),
    };
  }

  return { ok: true, ...usageFromSnapshot(snapshot), cost, eventId: result.event_id ?? null };
}

/** Old daily-limit path, used only until usage_limits.sql is installed. */
async function legacySpend(
  userId: string,
  cost: number,
  scope: string,
  plan: Plan,
  unlimited: boolean
): Promise<SpendTokensResult> {
  if (unlimited) {
    const usage = await legacyDailyUsage(userId, plan, true);
    return { ok: true, ...usage, cost: 0, eventId: null };
  }
  const date = todayDateString();
  const limit = dailyTokenLimitForPlan(plan);
  const { data: newCount, error } = await supabaseServer.rpc("spend_tokens", {
    p_user_id: userId,
    p_date: date,
    p_cost: cost,
    p_limit: limit,
  });
  if (error) return spendFailed(userId, scope, error.message);

  if (newCount === null || newCount === undefined) {
    const usage = await legacyDailyUsage(userId, plan, false);
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "Daily token limit reached.",
          paywall: true,
          plan,
          cost,
          limitWindow: "day",
          tokensUsed: usage.tokensUsed,
          tokensLimit: limit,
          tokensRemaining: usage.tokensRemaining,
          resetAt: nextResetIso(),
        },
        { status: 402 }
      ),
    };
  }

  const tokensUsed = Math.max(0, Number(newCount) || 0);
  return {
    ok: true,
    plan,
    tokensUsed,
    tokensLimit: limit,
    tokensRemaining: limit === null ? null : Math.max(0, limit - tokensUsed),
    date,
    limitWindow: "day",
    resetAt: nextResetIso(),
    bonusBalance: 0,
    cost,
    eventId: null,
  };
}

/**
 * Give tokens back when the AI call fails after we charged for it, so people
 * never pay for an error. Best-effort: a failed refund is logged, not thrown.
 */
export async function refundTokens(userId: string, spend: SpendTokensResult): Promise<void> {
  if (!spend.ok || spend.cost <= 0) return;
  const { error } =
    spend.eventId !== null
      ? await supabaseServer.rpc("usage_refund", { p_user_id: userId, p_event_id: spend.eventId })
      : await supabaseServer.rpc("refund_tokens", {
          p_user_id: userId,
          p_date: spend.date,
          p_cost: spend.cost,
        });
  if (error) console.error("[tokens] refund failed:", safeErrorMessage(error, "unknown"));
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
    limitWindow: spend.limitWindow,
    resetAt: spend.resetAt,
    bonusBalance: spend.bonusBalance,
  };
}
