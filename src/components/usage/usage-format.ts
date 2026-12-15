import type { UsageSnapshot } from "@/lib/tokens-shared";

export type UsageResponse = UsageSnapshot & {
  pace: { window: "session" | "week"; runOutAt: string } | null;
  breakdown: { tool: string; label: string; tokens: number }[];
  now: string;
};

export const PLAN_NAME = { free: "Free", pro: "Pro", annual: "Annual" } as const;

function sameDay(a: Date, b: Date) {
  return a.toDateString() === b.toDateString();
}

/** "at 3:40 PM", "tomorrow at 9:00 AM", "Wednesday at 2:00 PM" or "Dec 22 at 2:00 PM". */
export function formatWhen(iso: string, now: Date): string {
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

/** Short form for the header popup: "11:30 PM", "Tue 9:00 AM", "Dec 22". */
export function formatWhenShort(iso: string, now: Date): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (sameDay(d, now)) return `at ${time}`;
  const days = (d.getTime() - now.getTime()) / 86_400_000;
  if (days < 6) return `${d.toLocaleDateString(undefined, { weekday: "short" })} ${time}`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatElapsed(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

export function percentUsed(used: number, limit: number | null): number {
  if (limit === null || limit <= 0) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

export async function fetchUsage(): Promise<{ data: UsageResponse | null; error: string | null }> {
  try {
    const res = await fetch("/api/usage", { cache: "no-store" });
    const body = (await res.json()) as UsageResponse & { error?: string };
    if (!res.ok) return { data: null, error: body.error ?? "Couldn't load your usage. Try again in a moment." };
    return { data: body, error: null };
  } catch {
    return { data: null, error: "Couldn't load your usage. Try again in a moment." };
  }
}
