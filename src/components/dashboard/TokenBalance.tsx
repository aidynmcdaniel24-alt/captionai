"use client";

import { usageColor } from "@/components/usage/usage-format";
import { UsagePopoverTrigger } from "@/components/usage/UsagePopoverTrigger";
import { isAnnualPlan } from "@/lib/plan";

type Props = {
  plan: "free" | "pro" | "annual" | null;
  tokensUsed: number | null;
  tokensLimit: number | null;
  tokensRemaining: number | null;
  /** Which limit the numbers describe (the one with the least room left). */
  limitWindow?: "session" | "week" | "day" | null;
  bonusBalance?: number;
};

const WINDOW_LABEL: Record<"session" | "week" | "day", string> = {
  session: "this 5-hour session",
  week: "this week",
  day: "today",
};

/**
 * Compact token balance in the dashboard header. Shows the limit with the
 * least room left (5-hour session or week); click it for the usage popup.
 */
export function TokenBalance({
  plan,
  tokensUsed,
  tokensLimit,
  tokensRemaining,
  limitWindow,
  bonusBalance = 0,
}: Props) {
  const unlimited = tokensLimit === null;

  if (unlimited) {
    return (
      <UsagePopoverTrigger
        label="Unlimited tokens — show usage limits"
        className="inline-flex items-center gap-2 rounded-full border border-purple-300/70 bg-gradient-to-r from-purple-100 to-fuchsia-100 px-3 py-1.5 text-xs font-semibold text-purple-900 shadow-sm transition hover:opacity-90 dark:border-purple-500/40 dark:from-purple-950/60 dark:to-fuchsia-950/60 dark:text-purple-100"
      >
        <span aria-hidden>{isAnnualPlan(plan) ? "✨" : "♾️"}</span>
        <span>{isAnnualPlan(plan) ? "Annual — Unlimited" : "Unlimited tokens"}</span>
        <span aria-hidden className="text-[10px] opacity-70">▾</span>
      </UsagePopoverTrigger>
    );
  }

  if (!plan || tokensUsed === null) {
    return null;
  }

  const remaining =
    typeof tokensRemaining === "number" ? tokensRemaining : Math.max(0, tokensLimit - tokensUsed);
  const used = Math.min(tokensLimit, Math.max(0, tokensUsed));
  const pct = tokensLimit > 0 ? Math.min(100, Math.floor((used / tokensLimit) * 100)) : 100;
  // Same rule as the bars: "low" in the red zone (90%+).
  const low = pct >= 90;
  const windowLabel = WINDOW_LABEL[limitWindow ?? "session"];

  const barColor = usageColor(pct).bar;

  return (
    <UsagePopoverTrigger
      label={`${remaining} of ${tokensLimit} tokens left ${windowLabel} — show usage limits`}
      className="flex w-full max-w-xs flex-col gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-left shadow-sm transition hover:border-purple-300 sm:w-auto dark:border-zinc-700 dark:bg-zinc-900/80 dark:hover:border-purple-500/50"
    >
      <span className="flex items-center justify-between gap-3 text-xs font-medium">
        <span className="inline-flex items-center gap-1 text-zinc-700 dark:text-zinc-200">
          <span aria-hidden>🪙</span>
          <span className="tabular-nums">
            {remaining} / {tokensLimit}
          </span>
          {bonusBalance > 0 ? (
            <span className="ml-1 rounded-full bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800 dark:bg-purple-950/60 dark:text-purple-200">
              +{bonusBalance} bonus
            </span>
          ) : null}
        </span>
        {low ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
            {remaining <= 0 ? "⛔ Limit" : "⚠️ Low"}
          </span>
        ) : (
          <span aria-hidden className="text-[10px] text-zinc-400">▾</span>
        )}
      </span>
      <span className="relative block h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800" aria-hidden>
        <span
          className={`block h-full rounded-full ${barColor} transition-[width] duration-300`}
          style={{ width: `${pct}%` }}
        />
      </span>
      <span className="text-[11px] leading-tight text-zinc-500 dark:text-zinc-400">
        {remaining <= 0
          ? "Limit reached — paused until reset"
          : low
            ? `⚠️ ${remaining} left ${windowLabel}`
            : `Left ${windowLabel}`}
      </span>
    </UsagePopoverTrigger>
  );
}
