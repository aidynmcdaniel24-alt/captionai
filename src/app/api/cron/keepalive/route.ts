import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { rateLimitByIpDurable } from "@/lib/security/api-guard";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Daily Vercel Cron (see vercel.json). Supabase's free plan pauses a project
 * after about a week without activity, which takes the whole site down; one
 * tiny read a day keeps it awake.
 *
 * Vercel sends "Authorization: Bearer <CRON_SECRET>" when CRON_SECRET is set.
 * Without the secret the route still works but is limited to 2 calls an hour
 * per visitor, and it only does a harmless one-row read.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const authorized = Boolean(secret) && safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`);

  if (secret && !authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!secret) {
    const limited = await rateLimitByIpDurable(req, "cron:keepalive", { max: 2, windowMs: 60 * 60_000 });
    if (limited) return limited;
  }

  const { error } = await supabaseServer.from("subscriptions").select("user_id", { head: true, count: "exact" }).limit(1);
  if (error) {
    console.error("[cron/keepalive] database check failed:", error.message);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  return NextResponse.json({ ok: true, time: new Date().toISOString() });
}
