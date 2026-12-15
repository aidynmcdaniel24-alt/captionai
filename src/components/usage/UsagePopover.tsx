"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties, type Ref } from "react";
import type { UsageWindow } from "@/lib/tokens-shared";
import {
  fetchUsage,
  formatWhenShort,
  percentUsed,
  PLAN_NAME,
  usageColor,
  type UsageResponse,
} from "@/components/usage/usage-format";

function LimitRow({
  title,
  w,
  now,
}: {
  title: string;
  w: UsageWindow;
  now: Date;
}) {
  const unlimited = w.limit === null;
  const pct = percentUsed(w.used, w.limit);
  const color = usageColor(pct);
  const full = !unlimited && pct >= 100;
  const reset = w.resetsAt ? `Resets ${formatWhenShort(w.resetsAt, now)}` : "Starts on first use";
  return (
    <div className="py-2.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-semibold text-zinc-900 dark:text-zinc-100">{title}</span>
        <span className="whitespace-nowrap text-xs text-zinc-500 dark:text-zinc-400">
          {reset}
          <span className={`ml-2 font-medium tabular-nums ${color.text}`}>
            {unlimited ? "Unlimited" : `${pct}%`}
          </span>
        </span>
      </div>
      {full ? (
        <p className="mt-0.5 text-[11px] font-medium text-red-600 dark:text-red-400">
          Limit reached. AI tools are paused until it resets.
        </p>
      ) : null}
      <div
        className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700"
        role="progressbar"
        aria-label={`${title} usage`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div className={`h-full rounded-full ${color.bar} transition-[width] duration-500`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/**
 * Compact "Plan usage limits" panel (like Claude's): 5-hour and weekly bars
 * with reset time and percent, plus "See all" → Settings → Usage.
 */
export function UsagePopover({
  onClose,
  style,
  panelRef,
}: {
  onClose: () => void;
  style?: CSSProperties;
  panelRef?: Ref<HTMLDivElement>;
}) {
  const [data, setData] = useState<UsageResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => new Date());

  useEffect(() => {
    let cancelled = false;
    void fetchUsage().then((result) => {
      if (cancelled) return;
      setData(result.data);
      setError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Plan usage limits"
      style={style}
      className="fixed z-[100] w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-zinc-200 bg-white p-4 shadow-xl shadow-black/10 dark:border-zinc-700 dark:bg-zinc-900 dark:shadow-black/40"
    >
      <div className="flex items-center justify-between gap-3 border-b border-zinc-100 pb-2 dark:border-zinc-800">
        <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          Plan usage limits{data ? ` · ${PLAN_NAME[data.plan]}` : ""}
        </span>
        <Link
          href="/settings/usage"
          onClick={onClose}
          className="text-xs font-semibold text-zinc-800 hover:underline dark:text-zinc-100"
        >
          See all →
        </Link>
      </div>

      {error ? <p className="pt-3 text-xs text-amber-700 dark:text-amber-300">{error}</p> : null}

      {!data && !error ? (
        <div className="space-y-3 pt-3" aria-busy>
          <div className="h-8 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-8 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
        </div>
      ) : null}

      {data ? (
        <div className="pt-1">
          <LimitRow title="5-hour limit" w={data.session} now={now} />
          <LimitRow title="Weekly · all tools" w={data.week} now={now} />
          <div className="flex items-center justify-between gap-2 pt-1 text-xs">
            <span className="text-purple-700 dark:text-purple-300">
              {data.bonus.balance > 0 ? `+${data.bonus.balance.toLocaleString()} bonus credits (used first)` : ""}
            </span>
            <Link
              href="/settings/usage#buy"
              onClick={onClose}
              className="shrink-0 font-semibold text-purple-700 hover:underline dark:text-purple-300"
            >
              Buy more tokens
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
