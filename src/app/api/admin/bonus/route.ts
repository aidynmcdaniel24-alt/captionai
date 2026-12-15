import { NextResponse } from "next/server";
import { resolveIsClerkAdmin } from "@/lib/admin";
import { logAdminEvent } from "@/lib/admin-log";
import { RATE_LIMITS, rateLimitByUserDurable, requireUser } from "@/lib/security/api-guard";
import { readJsonWithLimit, REQUEST_SIZE_LIMITS } from "@/lib/security/request-size";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin-only: give an account bonus credits (promos, comps, apologies).
 * Body: { amount: 1-100000, userId?: "user_...", expiresInDays?: 1-365, note?: string }.
 * With no userId it credits the admin's own account. Bonus credits are spent
 * before the session/week limits and don't count toward them.
 */
export async function POST(req: Request) {
  const authResult = await requireUser(req, "admin:bonus");
  if (!authResult.ok) return authResult.response;
  const { userId: adminId } = authResult;

  if (!(await resolveIsClerkAdmin(adminId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rateLimited = await rateLimitByUserDurable(adminId, "admin:bonus", RATE_LIMITS.adminApi);
  if (rateLimited) return rateLimited;

  const bodyResult = await readJsonWithLimit<{
    amount?: unknown;
    userId?: unknown;
    expiresInDays?: unknown;
    note?: unknown;
  }>(req, REQUEST_SIZE_LIMITS.default);
  if (!bodyResult.ok) return bodyResult.response;
  const { amount, userId, expiresInDays, note } = bodyResult.data;

  if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1 || amount > 100_000) {
    return NextResponse.json({ error: "amount must be a whole number from 1 to 100000." }, { status: 400 });
  }
  const target = userId === undefined ? adminId : userId;
  if (typeof target !== "string" || !/^user_[A-Za-z0-9]{10,64}$/.test(target)) {
    return NextResponse.json({ error: "Invalid userId." }, { status: 400 });
  }
  let expiresAt: string | null = null;
  if (expiresInDays !== undefined) {
    if (typeof expiresInDays !== "number" || !Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 365) {
      return NextResponse.json({ error: "expiresInDays must be 1 to 365." }, { status: 400 });
    }
    expiresAt = new Date(Date.now() + expiresInDays * 86_400_000).toISOString();
  }
  const cleanNote = typeof note === "string" ? note.slice(0, 200) : null;

  const { data, error } = await supabaseServer.rpc("usage_grant_bonus", {
    p_user_id: target,
    p_amount: amount,
    p_expires_at: expiresAt,
    p_note: cleanNote,
  });
  if (error) {
    console.error("[admin/bonus] grant failed:", error.message);
    return NextResponse.json({ error: "Could not grant bonus credits." }, { status: 500 });
  }

  await logAdminEvent("info", "admin granted bonus credits", { adminId, target, amount, expiresAt });
  return NextResponse.json({ ok: true, userId: target, balance: data, expiresAt });
}
