import { clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { logAdminEvent } from "@/lib/admin-log";
import { rateLimitByUserDurable, requireUser } from "@/lib/security/api-guard";
import { readJsonWithLimit, REQUEST_SIZE_LIMITS } from "@/lib/security/request-size";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The user's own content and usage. Financial and affiliate records are kept
// (refunds, tax and payout history), but nothing in them identifies captions.
const USER_TABLES = [
  "caption_favorites",
  "caption_ratings",
  "caption_copies",
  "caption_collection_items",
  "caption_collections",
  "caption_history",
  "ab_experiments",
  "brand_voice",
  "usage",
  "usage_windows",
  "token_events",
  "bonus_credits",
  "notification_emails",
] as const;

/**
 * Permanently delete the signed-in account. Body: { confirm: "DELETE" }.
 * Paid plans must be canceled first (same rule as Claude), so nobody is
 * billed for an account that no longer exists.
 */
export async function POST(req: Request) {
  const authResult = await requireUser(req, "account:delete");
  if (!authResult.ok) return authResult.response;
  const { userId } = authResult;

  const rateLimited = await rateLimitByUserDurable(userId, "account:delete", { max: 3, windowMs: 60 * 60_000 });
  if (rateLimited) return rateLimited;

  const bodyResult = await readJsonWithLimit<{ confirm?: unknown }>(req, REQUEST_SIZE_LIMITS.default);
  if (!bodyResult.ok) return bodyResult.response;
  if (bodyResult.data.confirm !== "DELETE") {
    return NextResponse.json({ error: 'Type DELETE to confirm.' }, { status: 400 });
  }

  const { data: sub } = await supabaseServer.from("subscriptions").select("plan").eq("user_id", userId).maybeSingle();
  if (sub?.plan === "pro" || sub?.plan === "annual") {
    return NextResponse.json(
      { error: "Cancel your subscription first (Settings → Billing), then delete your account.", needsCancel: true },
      { status: 409 }
    );
  }

  for (const table of USER_TABLES) {
    const { error } = await supabaseServer.from(table).delete().eq("user_id", userId);
    if (error && error.code !== "42P01") {
      console.error(`[account/delete] ${table}:`, error.message);
      return NextResponse.json({ error: "Could not delete your data. Nothing was removed from your login." }, { status: 500 });
    }
  }
  await supabaseServer.from("subscriptions").delete().eq("user_id", userId);

  try {
    const client = await clerkClient();
    await client.users.deleteUser(userId);
  } catch (error) {
    console.error("[account/delete] clerk delete failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json(
      { error: "Your data was deleted, but the login could not be removed. Contact support to finish." },
      { status: 500 }
    );
  }

  await logAdminEvent("info", "account deleted by user", { userId });
  return NextResponse.json({ ok: true });
}
