"use client";

import { UserProfile } from "@clerk/nextjs";
import type { ComponentProps } from "react";
import { UsageView } from "@/components/usage/UsageView";

type Appearance = ComponentProps<typeof UserProfile>["appearance"];

function UsageIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} className="h-4 w-4" aria-hidden>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 4.5V8l2.5 1.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Clerk's settings panel (Account, Security) plus our own Usage tab, the
 * same way Claude shows usage inside Settings. Lives at /settings/usage.
 */
export function SettingsUserProfile({ appearance }: { appearance: Appearance }) {
  return (
    <UserProfile routing="path" path="/settings" appearance={appearance}>
      <UserProfile.Page label="account" />
      <UserProfile.Page label="security" />
      <UserProfile.Page label="Usage" url="usage" labelIcon={<UsageIcon />}>
        <UsageView />
      </UserProfile.Page>
    </UserProfile>
  );
}
