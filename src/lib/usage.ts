import "server-only";

import { supabaseServer } from "@/lib/supabase/server";
import {
  planLimits,
  SESSION_HOURS,
  TOOL_LABELS,
  WEEK_DAYS,
  type PlanName,
  type UsageSnapshot,
  type UsageWindow,
  type UsageWindowName,
} from "@/lib/tokens-shared";

export const SESSION_MS = SESSION_HOURS * 60 * 60 * 1000;
export const WEEK_MS = WEEK_DAYS * 24 * 60 * 60 * 1000;

type WindowsRow = {
  session_start: string | null;
  session_used: number | null;
  week_start: string | null;
  week_used: number | null;
};

/** Raw state as returned by usage_spend or read from the tables. */
export type RawUsage = {
  session_start: string | null;
  session_used: number;
  week_start: string | null;
  week_used: number;
  bonus_balance: number;
  bonus_expires_at: string | null;
};

/** True when the Postgres error means the usage tables/functions aren't installed yet. */
export function isMissingUsageSchema(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  // 42P01 undefined table, 42883 undefined function, PGRST202/205 not in schema cache.
  return code === "42P01" || code === "42883" || code === "PGRST202" || code === "PGRST205";
}

/** Apply the same window roll-over as usage_spend, without writing. */
function rollWindows(raw: RawUsage, nowMs: number): RawUsage {
  const out = { ...raw };
  if (out.session_start && nowMs >= Date.parse(out.session_start) + SESSION_MS) {
    out.session_start = null;
    out.session_used = 0;
  }
  if (out.week_start) {
    const start = Date.parse(out.week_start);
    if (nowMs >= start + WEEK_MS) {
      const weeks = Math.floor((nowMs - start) / WEEK_MS);
      out.week_start = new Date(start + weeks * WEEK_MS).toISOString();
      out.week_used = 0;
    }
  }
  if (out.bonus_expires_at && Date.parse(out.bonus_expires_at) <= nowMs) {
    out.bonus_balance = 0;
  }
  return out;
}

function windowOf(used: number, limit: number | null, startIso: string | null, lengthMs: number): UsageWindow {
  const startedAt = startIso ? new Date(startIso).toISOString() : null;
  return {
    used: Math.max(0, used),
    limit,
    startedAt,
    resetsAt: startedAt ? new Date(Date.parse(startedAt) + lengthMs).toISOString() : null,
  };
}

/** Turn raw window state into the snapshot the API and UI use. */
export function toSnapshot(raw: RawUsage, plan: PlanName, unlimited: boolean, nowMs = Date.now()): UsageSnapshot {
  const r = rollWindows(raw, nowMs);
  const limits = planLimits(plan);
  const session = windowOf(r.session_used, unlimited ? null : limits.session, r.session_start, SESSION_MS);
  const week = windowOf(r.week_used, unlimited ? null : limits.week, r.week_start, WEEK_MS);
  const roomSession = session.limit === null ? Infinity : session.limit - session.used;
  const roomWeek = week.limit === null ? Infinity : week.limit - week.used;
  const binding: UsageWindowName = roomWeek < roomSession ? "week" : "session";
  return {
    plan,
    unlimited,
    session,
    week,
    bonus: { balance: Math.max(0, r.bonus_balance), expiresAt: r.bonus_expires_at },
    binding,
  };
}

/** Read the current snapshot. Returns null when the usage tables aren't installed. */
export async function readUsageSnapshot(
  userId: string,
  plan: PlanName,
  unlimited: boolean
): Promise<UsageSnapshot | null> {
  const [win, bonus] = await Promise.all([
    supabaseServer
      .from("usage_windows")
      .select("session_start, session_used, week_start, week_used")
      .eq("user_id", userId)
      .maybeSingle<WindowsRow>(),
    supabaseServer
      .from("bonus_credits")
      .select("balance, expires_at")
      .eq("user_id", userId)
      .maybeSingle<{ balance: number | null; expires_at: string | null }>(),
  ]);
  if (isMissingUsageSchema(win.error)) return null;
  if (win.error) console.error("[usage] read windows failed:", win.error.message);

  return toSnapshot(
    {
      session_start: win.data?.session_start ?? null,
      session_used: win.data?.session_used ?? 0,
      week_start: win.data?.week_start ?? null,
      week_used: win.data?.week_used ?? 0,
      bonus_balance: bonus.data?.balance ?? 0,
      bonus_expires_at: bonus.data?.expires_at ?? null,
    },
    plan,
    unlimited
  );
}

export type ToolBreakdownRow = { tool: string; label: string; tokens: number };

/** Tokens spent per tool since `sinceIso` (this week), biggest first. */
export async function readToolBreakdown(userId: string, sinceIso: string): Promise<ToolBreakdownRow[]> {
  const { data, error } = await supabaseServer
    .from("token_events")
    .select("tool, cost")
    .eq("user_id", userId)
    .gte("created_at", sinceIso)
    .limit(5000);
  if (error) {
    if (!isMissingUsageSchema(error)) console.error("[usage] breakdown failed:", error.message);
    return [];
  }
  const totals = new Map<string, number>();
  for (const row of data ?? []) {
    totals.set(row.tool, (totals.get(row.tool) ?? 0) + (row.cost ?? 0));
  }
  return [...totals.entries()]
    .map(([tool, tokens]) => ({ tool, label: TOOL_LABELS[tool] ?? tool, tokens }))
    .filter((r) => r.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens);
}

export type PaceForecast = {
  window: UsageWindowName;
  /** ISO time the user is on track to hit the limit, before the window resets. */
  runOutAt: string;
} | null;

/**
 * "At this pace you'll run out …" — straight-line projection of the current
 * spend rate. Only warns when the run-out comes before the window resets,
 * and only after enough of the window has passed to judge a pace.
 */
export function paceForecast(s: UsageSnapshot, nowMs = Date.now()): PaceForecast {
  const check = (name: UsageWindowName, w: UsageWindow, minElapsedMs: number): PaceForecast => {
    if (w.limit === null || !w.startedAt || !w.resetsAt || w.used <= 0) return null;
    const start = Date.parse(w.startedAt);
    const reset = Date.parse(w.resetsAt);
    const elapsed = Math.max(nowMs - start, minElapsedMs);
    const rate = w.used / elapsed; // tokens per ms
    const left = w.limit - w.used;
    if (left <= 0) return { window: name, runOutAt: new Date(nowMs).toISOString() };
    const runOut = nowMs + left / rate;
    return runOut < reset ? { window: name, runOutAt: new Date(runOut).toISOString() } : null;
  };
  // Weekly pace is the one worth warning about (like Claude); fall back to the session.
  return check("week", s.week, 6 * 60 * 60 * 1000) ?? check("session", s.session, 30 * 60 * 1000);
}
