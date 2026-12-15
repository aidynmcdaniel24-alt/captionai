"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PLAN_LIMITS, SESSION_HOURS, WEEK_DAYS, type UsageWindow } from "@/lib/tokens-shared";
import { BuyCredits } from "@/components/usage/BuyCredits";
import {
  fetchUsage,
  formatElapsed,
  formatWhen,
  percentUsed,
  PLAN_NAME,
  usageColor,
  type UsageResponse,
} from "@/components/usage/usage-format";

// One color per tool slot, most-used first (literal classes so Tailwind keeps them).
const SEGMENT_COLORS = [
  "bg-purple-500",
  "bg-fuchsia-500",
  "bg-sky-500",
  "bg-emerald-500",
  "bg-amber-500",
  "bg-rose-500",
  "bg-teal-500",
  "bg-indigo-500",
];
const OTHER_COLOR = "bg-zinc-400";

function UsageRow({
  title,
  window: w,
  kind,
  now,
}: {
  title: string;
  window: UsageWindow;
  kind: "session" | "week";
  now: Date;
}) {
  const unlimited = w.limit === null;
  const pct = percentUsed(w.used, w.limit);
  const started = Boolean(w.startedAt && w.resetsAt);
  const start = started ? Date.parse(w.startedAt!) : 0;
  const reset = started ? Date.parse(w.resetsAt!) : 0;
  const progress = started ? Math.min(1, Math.max(0, (now.getTime() - start) / (reset - start))) : 0;
  const nowLabel = started
    ? kind === "session"
      ? `Now: ${formatElapsed(now.getTime() - start)} of ${SESSION_HOURS} hr`
      : `Now: day ${Math.min(WEEK_DAYS, Math.floor((now.getTime() - start) / 86_400_000) + 1)} of ${WEEK_DAYS}`
    : null;
  const subtitle = started ? `Resets ${formatWhen(w.resetsAt!, now)}` : "Starts when you use an AI tool";
  const barColor = usageColor(pct).bar;

  return (
    <div className="grid grid-cols-1 gap-3 py-4 sm:grid-cols-[170px_1fr_64px] sm:items-center sm:gap-6">
      <div>
        <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</p>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{subtitle}</p>
      </div>
      <div>
        <div
          className="relative h-2.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800"
          role="progressbar"
          aria-label={`${title} usage`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div className={`h-full rounded-full ${barColor} transition-[width] duration-500`} style={{ width: `${pct}%` }} />
          {started ? (
            <div
              className="absolute -top-1 h-[18px] w-0.5 rounded bg-zinc-900 dark:bg-white dark:bg-zinc-900"
              style={{ left: `calc(${(progress * 100).toFixed(2)}% - 1px)` }}
              aria-hidden
            />
          ) : null}
        </div>
        {nowLabel ? (
          <p
            className="mt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400"
            style={{ paddingLeft: `max(0px, calc(${(progress * 100).toFixed(2)}% - 3.5rem))` }}
          >
            {nowLabel}
          </p>
        ) : null}
      </div>
      <p className="text-sm font-medium tabular-nums text-zinc-700 dark:text-zinc-300 sm:text-right">
        {unlimited ? "Unlimited" : `${pct}%`}
        <span className="block text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
          {unlimited ? `${w.used.toLocaleString()} used` : `${w.used.toLocaleString()} / ${w.limit!.toLocaleString()}`}
        </span>
      </p>
    </div>
  );
}

function Breakdown({ rows }: { rows: UsageResponse["breakdown"] }) {
  const total = rows.reduce((s, r) => s + r.tokens, 0);
  if (total === 0) {
    return (
      <p className="py-4 text-sm text-zinc-500 dark:text-zinc-400">
        Nothing used yet this week. Generate some captions and it will show up here.
      </p>
    );
  }
  const top = rows.slice(0, SEGMENT_COLORS.length);
  const otherTokens = rows.slice(SEGMENT_COLORS.length).reduce((s, r) => s + r.tokens, 0);
  const items = [
    ...top.map((r, i) => ({ ...r, color: SEGMENT_COLORS[i]! })),
    ...(otherTokens > 0 ? [{ tool: "other", label: "Other tools", tokens: otherTokens, color: OTHER_COLOR }] : []),
  ];

  return (
    <div>
      <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800" aria-hidden>
        {items.map((it) => (
          <div key={it.tool} className={it.color} style={{ width: `${(it.tokens / total) * 100}%` }} />
        ))}
      </div>
      <ul className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800">
        {items.map((it) => (
          <li key={it.tool} className="flex items-center gap-3 py-2 text-sm">
            <span className={`h-3 w-3 shrink-0 rounded-sm ${it.color}`} aria-hidden />
            <span className="flex-1 text-zinc-800 dark:text-zinc-200">{it.label}</span>
            <span className="tabular-nums text-zinc-500 dark:text-zinc-400">{it.tokens.toLocaleString()}</span>
            <span className="w-12 text-right font-medium tabular-nums text-zinc-700 dark:text-zinc-300">
              {((it.tokens / total) * 100).toFixed(1)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Full usage view (Settings → Usage): 5-hour and weekly bars with reset times
 * and a "Now" marker, a pace warning, bonus credits and a per-tool breakdown.
 * Light-only styling because it renders inside Clerk's light settings panel.
 */
export function UsageView() {
  const [data, setData] = useState<UsageResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    const result = await fetchUsage();
    if (result.data) setData(result.data);
    setError(result.error);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch; state is set after the response arrives
    void load();
    const refresh = setInterval(() => void load(), 60_000);
    const tick = setInterval(() => setNow(new Date()), 30_000);
    return () => {
      clearInterval(refresh);
      clearInterval(tick);
    };
  }, [load]);

  const upgradeHref = data?.plan === "free" ? "/upgrade" : "/pricing";
  const upgradeLabel = data?.plan === "free" ? "Upgrade to Pro" : "Go Annual";

  return (
    <div className="text-zinc-900 dark:text-zinc-100">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-semibold">Your usage</h2>
        {data ? (
          <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-semibold text-purple-800 dark:bg-purple-950/60 dark:text-purple-200">
            {PLAN_NAME[data.plan]}
          </span>
        ) : null}
      </div>

      {error ? (
        <p className="mt-4 rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-950/30 p-3 text-sm text-amber-900 dark:text-amber-100">{error}</p>
      ) : null}

      {!data && !error ? (
        <div className="mt-4 space-y-3" aria-busy>
          <div className="h-16 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-16 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
        </div>
      ) : null}

      {data ? (
        <>
          {data.pace && !data.unlimited ? (
            <div className="mt-4 flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-950/30 p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-amber-900 dark:text-amber-100">
                <span className="font-semibold">Heads up.</span> At this pace you&apos;ll hit your{" "}
                {data.pace.window === "week" ? "weekly" : "5-hour"} limit {formatWhen(data.pace.runOutAt, now)}, before it resets
                {data[data.pace.window].resetsAt ? ` ${formatWhen(data[data.pace.window].resetsAt!, now)}` : ""}.
              </p>
              {data.plan !== "annual" ? (
                <Link
                  href={upgradeHref}
                  className="inline-flex shrink-0 items-center justify-center rounded-lg bg-purple-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-purple-500"
                >
                  {upgradeLabel}
                </Link>
              ) : null}
            </div>
          ) : null}

          <div className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800 border-b border-zinc-200 dark:border-zinc-800">
            <UsageRow title="5-hour limit" window={data.session} kind="session" now={now} />
            <UsageRow title="Weekly · all tools" window={data.week} kind="week" now={now} />
          </div>

          <section className="border-b border-zinc-200 dark:border-zinc-800 py-4">
            <h3 className="text-sm font-semibold">Bonus credits</h3>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Used before your plan limits, so they don&apos;t count toward your 5-hour or weekly limit.
            </p>
            <div className="mt-3 flex items-baseline justify-between gap-4">
              <p className="text-sm text-zinc-700 dark:text-zinc-300">
                {data.bonus.balance > 0 ? (
                  <>
                    <span className="text-xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {data.bonus.balance.toLocaleString()}
                    </span>{" "}
                    tokens left
                  </>
                ) : (
                  "No bonus credits right now."
                )}
              </p>
              {data.bonus.balance > 0 && data.bonus.expiresAt ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Expires {formatWhen(data.bonus.expiresAt, now)}</p>
              ) : null}
            </div>
          </section>

          <BuyCredits onPurchased={load} />

          <section className="border-b border-zinc-200 dark:border-zinc-800 py-4">
            <h3 className="text-sm font-semibold">Where your tokens went this week</h3>
            <div className="mt-3">
              <Breakdown rows={data.breakdown} />
            </div>
          </section>

          <section className="py-4 text-sm">
            <h3 className="text-sm font-semibold">How limits work</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-600 dark:text-zinc-300">
              <li>A session starts with your first AI request and lasts {SESSION_HOURS} hours.</li>
              <li>Your week starts with your first request and resets every {WEEK_DAYS} days.</li>
              <li>Every tool shares the same limits. Failed requests are refunded.</li>
            </ul>
            <table className="mt-3 w-full text-left text-xs">
              <thead className="text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className="py-1 font-medium">Plan</th>
                  <th className="py-1 font-medium">Per 5-hour session</th>
                  <th className="py-1 font-medium">Per week</th>
                </tr>
              </thead>
              <tbody className="text-zinc-800 dark:text-zinc-200">
                {(["free", "pro", "annual"] as const).map((p) => (
                  <tr key={p} className={p === data.plan ? "font-semibold" : ""}>
                    <td className="py-1">{PLAN_NAME[p]}</td>
                    <td className="py-1 tabular-nums">{PLAN_LIMITS[p].session.toLocaleString()} tokens</td>
                    <td className="py-1 tabular-nums">{PLAN_LIMITS[p].week.toLocaleString()} tokens</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      ) : null}
    </div>
  );
}
