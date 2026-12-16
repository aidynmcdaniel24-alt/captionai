import "server-only";
import { currentUser } from "@clerk/nextjs/server";

/** Strip quotes / whitespace from Vercel env values (e.g. `"user_abc"`). */
function normalizeClerkUserId(raw: string): string {
  return raw.trim().replace(/^["']|["']$/g, "").trim();
}

function parseAdminIdsFromEnv(raw: string | undefined): string[] {
  if (!raw?.trim()) {
    return [];
  }
  return raw
    .split(/[,;\s]+/)
    .map(normalizeClerkUserId)
    .filter((id) => id.startsWith("user_"));
}

/**
 * Clerk user IDs allowed to access /admin and admin APIs.
 * CLERK_ADMIN_USER_ID: one id or comma-separated list.
 * Returns [] when unset — admin access is then controlled only by CLERK_ADMIN_EMAIL.
 */
export function resolveClerkAdminUserIds(): string[] {
  return parseAdminIdsFromEnv(process.env.CLERK_ADMIN_USER_ID);
}

/** Primary admin Clerk user — always bypasses daily token limits. */
export const BUILTIN_ADMIN_USER_ID = "user_3DBTV0OWOZNmbg6byLG465ZHpEe";

export function isClerkAdminUser(userId: string | undefined): boolean {
  if (!userId) {
    return false;
  }
  const normalized = normalizeClerkUserId(userId);
  const ids = resolveClerkAdminUserIds();
  if (ids.length === 0) {
    return false;
  }
  return ids.some((adminId) => adminId === normalized);
}

/**
 * Admin accounts skip token limits only when ADMIN_UNLIMITED_TOKENS=true.
 * Off by default so admins see the same limits and bars as their plan
 * (top up with bonus credits via /api/admin/bonus instead).
 */
export function hasUnlimitedTokens(userId: string | undefined): boolean {
  if (!userId || process.env.ADMIN_UNLIMITED_TOKENS?.trim() !== "true") {
    return false;
  }
  const normalized = normalizeClerkUserId(userId);
  if (normalized === BUILTIN_ADMIN_USER_ID) {
    return true;
  }
  return isClerkAdminUser(userId);
}

/** Optional email allowlist (CLERK_ADMIN_EMAIL), case-insensitive. */
export function isClerkAdminEmail(email: string | undefined | null): boolean {
  const allowed = process.env.CLERK_ADMIN_EMAIL?.trim().toLowerCase();
  if (!allowed || !email) {
    return false;
  }
  return email.trim().toLowerCase() === allowed.replace(/^["']|["']$/g, "");
}

/**
 * Admins must have two-step verification on. Admin access can change plans,
 * grant credits and read logs, so a stolen password alone must not be enough.
 * Opt out only for emergencies with ADMIN_REQUIRE_2FA=false.
 */
function adminNeeds2fa(): boolean {
  return process.env.ADMIN_REQUIRE_2FA?.trim().toLowerCase() !== "false";
}

/** User id match, or optional CLERK_ADMIN_EMAIL match for signed-in user — plus 2FA. */
export async function resolveIsClerkAdmin(userId: string | undefined): Promise<boolean> {
  if (!userId) {
    return false;
  }
  const user = await currentUser();
  if (!user || user.id !== userId) {
    return false;
  }

  let isAdmin = isClerkAdminUser(userId);
  if (!isAdmin) {
    // Only the PRIMARY email, and only if Clerk has verified it — otherwise
    // anyone who could add an unverified address could claim admin.
    const primary = user.primaryEmailAddress;
    isAdmin =
      Boolean(primary) &&
      primary!.verification?.status === "verified" &&
      isClerkAdminEmail(primary!.emailAddress);
  }
  if (!isAdmin) return false;

  if (adminNeeds2fa() && !user.twoFactorEnabled) {
    console.warn("[admin] admin access refused: two-step verification is off", { userId });
    return false;
  }
  return true;
}
