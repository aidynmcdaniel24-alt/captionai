"use client";

import { useClerk, useUser } from "@clerk/nextjs";
import { useTheme } from "@/components/ThemeProvider";
import { clerkAppearance } from "@/lib/clerk-appearance";
import { buttonClass, Row, SectionTitle } from "@/components/settings/ui";

export function SecuritySection() {
  const { user } = useUser();
  const clerk = useClerk();
  const { theme } = useTheme();
  const open = () => clerk.openUserProfile({ appearance: clerkAppearance(theme) });

  const twoFactorOn = Boolean(user?.twoFactorEnabled);
  const PROVIDER_NAMES: Record<string, string> = { google: "Google", github: "GitHub", apple: "Apple", facebook: "Facebook", microsoft: "Microsoft" };
  const connected = (user?.externalAccounts ?? [])
    .map((a) => String(a.provider ?? "").replace(/^oauth_/, ""))
    .filter(Boolean)
    .map((p) => PROVIDER_NAMES[p] ?? p.charAt(0).toUpperCase() + p.slice(1));

  return (
    <div>
      <SectionTitle description="Keep your account safe.">Sign-in &amp; security</SectionTitle>
      <Row label="Password" hint={user?.passwordEnabled ? "A password is set." : "You sign in without a password."}>
        <button type="button" className={buttonClass} onClick={open}>
          {user?.passwordEnabled ? "Change" : "Set password"}
        </button>
      </Row>
      <Row
        label="Two-step verification"
        hint={twoFactorOn ? "On. You'll confirm it's you with a second step when signing in." : "Off. Add an authenticator app or text codes for extra protection."}
      >
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
            twoFactorOn
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
              : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
          }`}
        >
          {twoFactorOn ? "On" : "Off"}
        </span>
        <button type="button" className={buttonClass} onClick={open}>
          {twoFactorOn ? "Manage" : "Set up"}
        </button>
      </Row>
      <Row
        label="Connected accounts"
        hint={connected.length ? `Signed in with ${connected.join(", ")}.` : "No Google or other accounts connected."}
      >
        <button type="button" className={buttonClass} onClick={open}>
          Manage
        </button>
      </Row>
    </div>
  );
}
