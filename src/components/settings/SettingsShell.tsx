"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { AccountSection } from "@/components/settings/sections/AccountSection";
import { AppearanceSection } from "@/components/settings/sections/AppearanceSection";
import { BillingSection } from "@/components/settings/sections/BillingSection";
import { DataSection } from "@/components/settings/sections/DataSection";
import { SecuritySection } from "@/components/settings/sections/SecuritySection";
import { UsageView } from "@/components/usage/UsageView";

import type { SettingsSection } from "@/components/settings/sections-list";

const icon = (d: ReactNode) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0" aria-hidden>
    {d}
  </svg>
);

const NAV: { id: SettingsSection; label: string; icon: ReactNode; group: number }[] = [
  {
    id: "account",
    label: "Account",
    group: 0,
    icon: icon(
      <>
        <circle cx="10" cy="7" r="3" />
        <path d="M4 17c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5" />
      </>
    ),
  },
  {
    id: "billing",
    label: "Billing",
    group: 0,
    icon: icon(
      <>
        <rect x="3" y="5" width="14" height="10" rx="2" />
        <path d="M3 8.5h14M6 12h3" />
      </>
    ),
  },
  {
    id: "usage",
    label: "Usage",
    group: 0,
    icon: icon(
      <>
        <circle cx="10" cy="10" r="7" />
        <path d="M10 6v4l2.5 1.5" />
      </>
    ),
  },
  {
    id: "appearance",
    label: "Appearance",
    group: 1,
    icon: icon(
      <>
        <circle cx="10" cy="10" r="7" />
        <path d="M10 3a7 7 0 0 0 0 14Z" fill="currentColor" />
      </>
    ),
  },
  {
    id: "security",
    label: "Security",
    group: 1,
    icon: icon(<path d="M10 3 4.5 5v4.5c0 3.5 2.4 6.2 5.5 7.5 3.1-1.3 5.5-4 5.5-7.5V5Z" />),
  },
  {
    id: "data",
    label: "Your data",
    group: 1,
    icon: icon(
      <>
        <ellipse cx="10" cy="5.5" rx="6" ry="2.5" />
        <path d="M4 5.5v9c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-9M4 10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5" />
      </>
    ),
  },
];

const TITLES: Record<SettingsSection, string> = {
  account: "Account",
  billing: "Billing",
  usage: "Usage",
  appearance: "Appearance",
  security: "Security",
  data: "Your data",
};

function SectionBody({ section }: { section: SettingsSection }) {
  switch (section) {
    case "billing":
      return <BillingSection />;
    case "usage":
      return <UsageView />;
    case "appearance":
      return <AppearanceSection />;
    case "security":
      return <SecuritySection />;
    case "data":
      return <DataSection />;
    default:
      return <AccountSection />;
  }
}

/** Settings page: sidebar of sections + the selected section (light and dark). */
export function SettingsShell({ section }: { section: SettingsSection }) {
  return (
    <main className="min-h-screen bg-zinc-50 px-4 py-6 text-zinc-900 sm:py-10 dark:bg-zinc-950 dark:text-zinc-100">
      <div className="mx-auto w-full max-w-5xl">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">Settings</h1>
          <Link href="/dashboard" className="text-sm font-medium text-purple-700 hover:underline dark:text-purple-300">
            ← Back to Studio
          </Link>
        </div>

        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm md:grid md:grid-cols-[220px_1fr] dark:border-zinc-800 dark:bg-zinc-900">
          <nav
            aria-label="Settings sections"
            className="flex gap-1 overflow-x-auto border-b border-zinc-200 p-2 md:flex-col md:overflow-visible md:border-b-0 md:border-r md:p-3 dark:border-zinc-800"
          >
            {NAV.map((item, i) => {
              const active = item.id === section;
              const href = item.id === "account" ? "/settings" : `/settings/${item.id}`;
              const newGroup = i > 0 && NAV[i - 1]!.group !== item.group;
              return (
                <div key={item.id} className="contents">
                  {newGroup ? <span className="mx-2 my-2 hidden h-px bg-zinc-200 md:block dark:bg-zinc-800" aria-hidden /> : null}
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition ${
                      active
                        ? "bg-zinc-100 font-semibold text-zinc-900 dark:bg-zinc-800 dark:text-white"
                        : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </Link>
                </div>
              );
            })}
          </nav>

          <section className="min-w-0 p-5 sm:p-7" aria-label={TITLES[section]}>
            <SectionBody section={section} />
          </section>
        </div>
      </div>
    </main>
  );
}
