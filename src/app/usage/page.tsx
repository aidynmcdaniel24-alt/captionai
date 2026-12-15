"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PLAN_LIMITS, SESSION_HOURS, WEEK_DAYS, type UsageSnapshot, type UsageWindow } from "@/lib/tokens-shared";

type UsageResponse = UsageSnapshot & {
  pace: { window: "session" | "week"; runOutAt: string } | null;
  breakdown: { tool: string; label: string; tokens: number }[];
  now: string;
};

const PLAN_NAME = { free: "Free", pro: "Pro", annual: "Annual" } as const;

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
const OTHER_COLOR = "bg-zinc-400 dark:bg-zinc-500";

function sameDay(a: Date, b: Date) {
  return a.toDateString() === b.toDateString();
}

/** "at 3:40 PM", "tomorrow at 9:00 AM", "Wednesday at 2:00 PM" or "Dec 22 at 2:00 PM". */
function formatWhen(iso: string, now: Date): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (sameDay(d, now)) return `at ${time}`;
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (sameDay(d, tomorrow)) return `tomorrow at ${time}`;
  const days = (d.getTime() - now.getTime()) / 86_400_000;
  if (days < 6) return `${d.toLocaleDateString(undefined, { weekday: "long" })} at ${time}`;
  return `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} at ${time}`;
}

function formatElapsed(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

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
  const pct = unlimited || !w.limit ? 0 : Math.min(100, Math.round((w.used / w.limit) * 100));
  const started = w.startedAt && w.resetsAt;
  const start = started ? Date.parse(w.startedAt!) : 0;
  const reset = started ? Date.parse(w.resetsAt!) : 0;
  const progress = started ? Math.min(1, Math.max(0, (now.getTime() - start) / (reset - start))) : 0;
  const nowLabel = started
    ? kind === "session"
      ? `Now: ${formatElapsed(now.getTime() - start)} of ${SESSION_HOURS} hr`
      : `Now: day ${Math.min(WEEK_DAYS, Math.floor((now.getTime() - start) / 86_400_000) + 1)} of ${WEEK_DAYS}`
    : null;
  const subtitle = started
    ? `Resets ${formatWhen(w.resetsAt!, now)}`
    : "Starts when you use an AI tool";
  const barColor = pct >= 90 ? "bg-rose-500" : pct >= 75 ? "bg-amber-500" : "bg-purple-500";

  return (
    <div className="grid grid-cols-1 gap-3 py-4 sm:grid-cols-[180px_1fr_72px] sm:items-center sm:gap-6">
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
              className="absolute -top-1 h-[18px] w-0.5 rounded bg-zinc-900 dark:bg-white"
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
      <p className="text-sm font-medium tabular-nums text-zinc-700 sm:text-right dark:text-zinc-300">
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
      <p className="py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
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
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800" aria-hidden>
        {items.map((it) => (
          <div key={it.tool} className={it.color} style={{ width: `${(it.tokens / total) * 100}%` }} />
        ))}
      </div>
      <ul className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800">
        {items.map((it) => (
          <li key={it.tool} className="flex items-center gap-3 py-2 text-sm">
            <span className={`h-3 w-3 shrink-0 rounded-sm ${it.color}`} aria-hidden />
            <span className="flex-1 text-zinc-800 dark:text-zinc-200">{it.label}</span>
            <span className="tabular-nums text-zinc-500 dark:text-zinc-400">{it.tokens.toLocaleString()}</span>
            <span className="w-12 text-right tabular-nums font-medium text-zinc-700 dark:text-zinc-300">
              {((it.tokens / total) * 100).toFixed(1)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function UsagePage() {
  const [data, setData] = useState<UsageResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/usage", { cache: "no-store" });
      const body = (await res.json()) as UsageResponse & { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Couldn't load your usage. Try again in a moment.");
        return;
      }
      setData(body);
      setError(null);
    } catch {
      setError("Couldn't load your usage. Try again in a moment.");
    }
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
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12">
      <Link
        href="/dashboard"
        className="text-sm font-medium text-purple-700 hover:underline dark:text-purple-300"
      >
        ← Back to Studio
      </Link>

      <div className="mt-4 flex items-center gap-3">
        <h1 className="text-2xl font-bold text-zinc-900 sm:text-3xl dark:text-white">Your usage</h1>
        {data ? (
          <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-semibold text-purple-800 dark:bg-purple-950/60 dark:text-purple-200">
            {PLAN_NAME[data.plan]}
          </span>
        ) : null}
      </div>

      {error ? (
        <p className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200">
          {error}
        </p>
      ) : null}

      {!data && !error ? (
        <div className="mt-6 space-y-3" aria-busy>
          <div className="h-24 animate-pulse rounded-2xl bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-40 animate-pulse rounded-2xl bg-zinc-200 dark:bg-zinc-800" />
        </div>
      ) : null}

      {data ? (
        <>
          {data.pace && !data.unlimited ? (
            <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-amber-500/40 dark:bg-amber-950/30">
              <p className="text-sm font-medium text-amber-900 dark:text-amber-100">
                <span className="font-semibold">Heads up.</span> At this pace you&apos;ll hit your{" "}
                {data.pace.window === "week" ? "weekly" : "5-hour"} limit{" "}
                {formatWhen(data.pace.runOutAt, now)}, before it resets
                {data[data.pace.window].resetsAt ? ` ${formatWhen(data[data.pace.window].resetsAt!, now)}` : ""}.
              </p>
              {data.plan !== "annual" ? (
                <Link
                  href={upgradeHref}
                  className="inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-purple-600 to-fuchsia-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:opacity-90"
                >
                  {upgradeLabel}
                </Link>
              ) : null}
            </div>
          ) : null}

          <section className="mt-6 rounded-2xl border border-zinc-200 bg-white px-5 py-2 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              <UsageRow title="Current session" window={data.session} kind="session" now={now} />
              <UsageRow title="This week" window={data.week} kind="week" now={now} />
            </div>
          </section>

          <section className="mt-6 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <h2 className="text-base font-semibold text-zinc-900 dark:text-white">Bonus credits</h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Used before your plan limits, so they don&apos;t count toward your 5-hour or weekly limit.
            </p>
            <div className="mt-4 flex items-baseline justify-between gap-4">
              <p className="text-sm text-zinc-700 dark:text-zinc-300">
                {data.bonus.balance > 0 ? (
                  <>
                    <span className="text-2xl font-bold tabular-nums text-zinc-900 dark:text-white">
                      {data.bonus.balance.toLocaleString()}
                    </span>{" "}
                    tokens left
                  </>
                ) : (
                  "No bonus credits right now."
                )}
              </p>
              {data.bonus.balance > 0 && data.bonus.expiresAt ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Expires {formatWhen(data.bonus.expiresAt, now)}
                </p>
              ) : null}
            </div>
          </section>

          <section className="mt-6 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <h2 className="text-base font-semibold text-zinc-900 dark:text-white">Where your tokens went this week</h2>
            <div className="mt-4">
              <Breakdown rows={data.breakdown} />
            </div>
          </section>

          <section className="mt-6 rounded-2xl border border-zinc-200 bg-white p-5 text-sm shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
            <h2 className="text-base font-semibold text-zinc-900 dark:text-white">How limits work</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-600 dark:text-zinc-400">
              <li>A session starts with your first AI request and lasts {SESSION_HOURS} hours.</li>
              <li>Your week starts with your first request and resets every {WEEK_DAYS} days.</li>
              <li>Every tool shares the same limits. Failed requests are refunded.</li>
            </ul>
            <table className="mt-4 w-full text-left text-xs">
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
    </main>
  );
}
