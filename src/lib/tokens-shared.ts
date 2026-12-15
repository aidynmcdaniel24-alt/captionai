/**
 * Token-system constants safe for both client and server. The server-only
 * helpers live in `tokens.ts` and import from here so we never duplicate
 * cost numbers across files.
 */

export const FREE_DAILY_TOKENS = 200;
export const PRO_DAILY_TOKENS = 1000;
/** Annual fair-use cap (tokens/day). Was unlimited; capped to stop runaway AI costs. */
export const ANNUAL_DAILY_TOKENS = 5000;

/** Free-plan low-balance warning threshold (tokens remaining). */
export const LOW_TOKEN_WARNING_THRESHOLD = 50;
/** Pro-plan low-balance warning threshold (tokens remaining). */
export const PRO_LOW_TOKEN_WARNING_THRESHOLD = 200;

export type PlanName = "free" | "pro" | "annual";

/**
 * Claude-style limits: a 5-hour session limit plus a weekly limit.
 * A session starts with your first AI request and ends 5 hours later.
 * The week starts with your first request and resets every 7 days after.
 * Bonus credits are spent first and don't count toward either limit.
 */
export const SESSION_HOURS = 5;
export const WEEK_DAYS = 7;

export const PLAN_LIMITS: Record<PlanName, { session: number; week: number }> = {
  free: { session: 100, week: 1000 },
  pro: { session: 400, week: 5000 },
  annual: { session: 2000, week: 25000 },
};

export function planLimits(plan: PlanName | null | undefined): { session: number; week: number } {
  return PLAN_LIMITS[plan === "pro" || plan === "annual" ? plan : "free"];
}

export type UsageWindowName = "session" | "week";

export type UsageWindow = {
  used: number;
  limit: number | null;
  /** ISO time the window started, or null when it hasn't started yet. */
  startedAt: string | null;
  /** ISO time the window resets, or null when it hasn't started yet. */
  resetsAt: string | null;
};

export type UsageSnapshot = {
  plan: PlanName;
  unlimited: boolean;
  session: UsageWindow;
  week: UsageWindow;
  bonus: { balance: number; expiresAt: string | null };
  /** The window with the least room left — what the header counter shows. */
  binding: UsageWindowName;
};

/** Friendly names for the per-tool breakdown (keyed by spend scope). */
export const TOOL_LABELS: Record<string, string> = {
  "captions:generate": "Captions",
  "captions:describe-image": "Describe a photo",
  "tools:hashtags": "Hashtags",
  "tools:bio": "Bio",
  "tools:ab-pair": "A/B test",
  "tools:rewrite": "Rewriter",
  "tools:translate-caption": "Platform adapter",
  "tools:emoji-suggest": "Emojis",
  "tools:optimize-length": "Length optimizer",
  "tools:hashtag-analyzer": "Hashtag strategy",
  "tools:grade-caption": "Grader",
  "tools:competitor-analyze": "Competitor analyzer",
  "tools:caption-calendar": "Caption calendar",
  "trending:get": "Trending ideas",
};

/**
 * Daily token cap for a plan. Annual has a high fair-use cap. Admin
 * overrides are handled separately at the call site via `hasUnlimitedTokens`.
 */
export function dailyTokenLimitForPlan(plan: PlanName | null | undefined): number | null {
  if (plan === "annual") return ANNUAL_DAILY_TOKENS;
  if (plan === "pro") return PRO_DAILY_TOKENS;
  return FREE_DAILY_TOKENS;
}

/** Tokens-remaining threshold under which we nudge the user to upgrade. */
export function lowTokenWarningThreshold(plan: PlanName | null | undefined): number {
  return plan === "pro"
    ? PRO_LOW_TOKEN_WARNING_THRESHOLD
    : LOW_TOKEN_WARNING_THRESHOLD;
}

export const TOKEN_COSTS = {
  caption: 10,
  hashtag: 5,
  bio: 5,
  abTest: 15,
  trending: 3,
  image: 5,
  // New AI tools
  rewrite: 5,
  translate: 5,
  emoji: 3,
  optimizeLength: 3,
  hashtagStrategy: 8,
  grade: 8,
  competitor: 8,
  calendar: 40,
} as const;

export type TokenCostKey = keyof typeof TOKEN_COSTS;

export type TokenInfo = {
  plan: "free" | "pro" | "annual";
  /** Used / limit / remaining of the binding window (session or week). */
  tokensUsed: number;
  tokensLimit: number | null;
  tokensRemaining: number | null;
  date?: string;
  cost?: number;
  limitWindow?: UsageWindowName | "day";
  resetAt?: string | null;
  bonusBalance?: number;
};
