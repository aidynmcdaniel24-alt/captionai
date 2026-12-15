"use client";

import { usageColor } from "@/components/usage/usage-format";
import { UsagePopoverTrigger } from "@/components/usage/UsagePopoverTrigger";

/**
 * Small Claude-style usage ring for the corner under the generate button.
 * The ring fills with the current limit's usage; click it for the usage popup.
 */
export function UsageRing({
  tokensUsed,
  tokensLimit,
}: {
  tokensUsed: number | null;
  tokensLimit: number | null;
}) {
  const unlimited = tokensLimit === null;
  const pct =
    unlimited || !tokensLimit || tokensUsed === null
      ? 0
      : Math.min(100, Math.max(0, Math.floor((tokensUsed / tokensLimit) * 100)));
  const r = 7;
  const circumference = 2 * Math.PI * r;
  const stroke = usageColor(pct).stroke;
  const label = unlimited ? "Usage: unlimited — show usage limits" : pct >= 100
      ? "Usage limit reached — show usage limits"
      : `Usage: ${pct}% used — show usage limits`;

  return (
    <UsagePopoverTrigger
      label={label}
      placement="above"
      className="inline-flex h-7 w-7 items-center justify-center rounded-full transition hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-500 dark:hover:bg-zinc-800"
    >
      <svg viewBox="0 0 20 20" className="h-5 w-5 -rotate-90" aria-hidden>
        <circle cx="10" cy="10" r={r} fill="none" strokeWidth="2.5" className="stroke-zinc-300 dark:stroke-zinc-700" />
        <circle
          cx="10"
          cy="10"
          r={r}
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
          className={`${stroke} transition-[stroke-dashoffset] duration-500`}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - pct / 100)}
        />
      </svg>
    </UsagePopoverTrigger>
  );
}
