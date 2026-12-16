import { NextResponse } from "next/server";
import { ADMIN_EVENTS, logAdminEventAsync } from "@/lib/admin-log";
import {
  RATE_LIMITS,
  rateLimitByIpDurable,
  safeErrorMessage,
} from "@/lib/security/api-guard";
import {
  readJsonWithLimit,
  REQUEST_SIZE_LIMITS,
} from "@/lib/security/request-size";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Body = { action?: "increment" | "decrement" };

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const rateLimited = await rateLimitByIpDurable(req, "testimonials:helpful", RATE_LIMITS.generalApi);
  if (rateLimited) return rateLimited;

  const { id } = await ctx.params;

  if (!id || !UUID_RE.test(id)) {
    return NextResponse.json({ error: "Invalid testimonial id." }, { status: 400 });
  }

  let action: "increment" | "decrement" = "increment";
  const bodyResult = await readJsonWithLimit<Body>(req, REQUEST_SIZE_LIMITS.default);
  if (bodyResult.ok) {
    if (bodyResult.data?.action === "decrement") action = "decrement";
  }

  // One helpful vote (and one undo) per visitor per review, so counts can't be pumped.
  const voteLimited = await rateLimitByIpDurable(
    req,
    `testimonials:helpful:${action}:${id}`,
    { max: 1, windowMs: 30 * 24 * 60 * 60_000 },
    "You've already voted on this review."
  );
  if (voteLimited) return voteLimited;

  const rpcName =
    action === "increment"
      ? "testimonials_increment_helpful"
      : "testimonials_decrement_helpful";

  const rpc = await supabaseServer.rpc(rpcName, { testimonial_id: id });

  if (!rpc.error && typeof rpc.data === "number") {
    if (action === "increment") {
      logAdminEventAsync("info", ADMIN_EVENTS.TESTIMONIAL_HELPFUL, {
        testimonial_id: id,
        helpful_count: rpc.data,
      });
    }
    return NextResponse.json({ ok: true, helpful_count: rpc.data });
  }

  const { data: existing, error: readErr } = await supabaseServer
    .from("testimonials")
    .select("helpful_count, approved")
    .eq("id", id)
    .maybeSingle();

  if (readErr) {
    return NextResponse.json(
      { error: safeErrorMessage(readErr, "Could not load testimonial.") },
      { status: 500 }
    );
  }

  if (!existing || !existing.approved) {
    return NextResponse.json(
      { error: "Testimonial not found." },
      { status: 404 }
    );
  }

  const current = existing.helpful_count ?? 0;
  const nextCount =
    action === "increment" ? current + 1 : Math.max(0, current - 1);

  const { data: updated, error: updateErr } = await supabaseServer
    .from("testimonials")
    .update({ helpful_count: nextCount })
    .eq("id", id)
    .select("helpful_count")
    .single();

  if (updateErr) {
    return NextResponse.json(
      { error: safeErrorMessage(updateErr, "Could not update helpful count.") },
      { status: 500 }
    );
  }

  if (action === "increment") {
    logAdminEventAsync("info", ADMIN_EVENTS.TESTIMONIAL_HELPFUL, {
      testimonial_id: id,
      helpful_count: updated.helpful_count,
    });
  }

  return NextResponse.json({ ok: true, helpful_count: updated.helpful_count });
}
