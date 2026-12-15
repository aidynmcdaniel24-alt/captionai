import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { SETTINGS_SECTIONS, type SettingsSection } from "@/components/settings/sections-list";

/**
 * Settings: Account, Billing, Usage, Appearance, Security, Your data.
 * /settings is Account; the other sections live at /settings/<section>.
 */
export default async function SettingsPage({ params }: { params: Promise<{ section?: string[] }> }) {
  const { userId } = await auth();
  if (!userId) {
    redirect("/sign-in?redirect_url=/settings");
  }

  const { section: parts } = await params;
  const requested = parts?.[0] ?? "account";
  if (parts && (parts.length > 1 || !(SETTINGS_SECTIONS as readonly string[]).includes(requested))) {
    redirect("/settings");
  }

  return <SettingsShell section={requested as SettingsSection} />;
}
