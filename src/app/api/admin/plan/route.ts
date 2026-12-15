import { NextResponse } from "next/server";
import { resolveIsClerkAdmin } from "@/lib/admin";
import { logAdminEvent } from "@/lib/admin-log";
import {
  RATE_LIMITS,
  rateLimitByUserDurable,
  requireUser,
} from "@/lib/security/api-guard";
import { readJsonWithLimit, REQUEST_SIZE_LIMITS } from "@/lib/security/request-size";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PLANS = ["free", "pro", "annual"] as const;
type Plan = (typeof PLANS)[number];

/**
 * Admin-only: set an account's plan without Stripe (comp accounts, testing).
 * Body: { plan: "free" | "pro" | "annual", userId?: "user_..." }.
 * With no userId it changes the admin's own account.
 */
export async function POST(req: Request) {
  const authResult = await requireUser(req, "admin:plan");
  if (!authResult.ok) return authResult.response;
  const { userId: adminId } = authResult;

  if (!(await resolveIsClerkAdmin(adminId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rateLimited = await rateLimitByUserDurable(adminId, "admin:plan", RATE_LIMITS.adminApi);
  if (rateLimited) return rateLimited;

  const bodyResult = await readJsonWithLimit<{ plan?: unknown; userId?: unknown }>(
    req,
    REQUEST_SIZE_LIMITS.default
  );
  if (!bodyResult.ok) return bodyResult.response;
  const { plan, userId } = bodyResult.data;

  if (typeof plan !== "string" || !PLANS.includes(plan as Plan)) {
    return NextResponse.json({ error: "plan must be free, pro or annual." }, { status: 400 });
  }
  const target = userId === undefined ? adminId : userId;
  if (typeof target !== "string" || !/^user_[A-Za-z0-9]{10,64}$/.test(target)) {
    return NextResponse.json({ error: "Invalid userId." }, { status: 400 });
  }

  const { error } = await supabaseServer
    .from("subscriptions")
    .upsert(
      { user_id: target, plan, updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    );
  if (error) {
    console.error("[admin/plan] upsert failed:", error.message);
    return NextResponse.json({ error: "Could not update the plan." }, { status: 500 });
  }

  await logAdminEvent("info", "admin set plan", { adminId, target, plan });
  return NextResponse.json({ ok: true, userId: target, plan });
}
