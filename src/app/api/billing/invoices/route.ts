import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { RATE_LIMITS, rateLimitByUser, requireUser } from "@/lib/security/api-guard";
import { getStripe } from "@/lib/stripe";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Refunded cents for a token-pack checkout. Null when Stripe can't be reached. */
async function refundedCents(stripe: Stripe, sessionId: string): Promise<number | null> {
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ["payment_intent.latest_charge"],
    });
    const intent = session.payment_intent;
    const charge = intent && typeof intent !== "string" ? intent.latest_charge : null;
    return charge && typeof charge !== "string" ? charge.amount_refunded : 0;
  } catch (error) {
    console.error("[billing/invoices] refund lookup failed:", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

/**
 * Settings → Billing: the user's recent Stripe invoices (subscription) and
 * token-pack purchases. Only ever reads the signed-in user's own customer.
 */
export async function GET(req: Request) {
  const authResult = await requireUser(req, "billing:invoices");
  if (!authResult.ok) return authResult.response;
  const { userId } = authResult;

  const rateLimited = rateLimitByUser(userId, "billing:invoices", RATE_LIMITS.generalApi);
  if (rateLimited) return rateLimited;

  const [{ data: sub }, { data: packs }] = await Promise.all([
    supabaseServer.from("subscriptions").select("stripe_customer_id").eq("user_id", userId).maybeSingle(),
    supabaseServer
      .from("credit_purchases")
      .select("stripe_session_id, pack, tokens, amount_cents, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(24),
  ]);

  const stripe = getStripe();
  const purchases = await Promise.all(
    (packs ?? []).map(async (p) => ({
      id: p.stripe_session_id as string,
      date: p.created_at as string,
      tokens: p.tokens as number,
      amountCents: p.amount_cents as number,
      refundedCents: stripe ? await refundedCents(stripe, p.stripe_session_id as string) : null,
    }))
  );

  const customerId = (sub?.stripe_customer_id as string | null | undefined)?.trim();
  if (!customerId || !stripe) {
    return NextResponse.json({ invoices: [], purchases });
  }

  try {
    const list = await stripe.invoices.list({ customer: customerId, limit: 24 });
    const invoices = list.data
      .filter((inv) => inv.status !== "draft")
      .map((inv) => ({
        id: inv.id,
        date: new Date((inv.created ?? 0) * 1000).toISOString(),
        totalCents: inv.total ?? 0,
        currency: inv.currency ?? "usd",
        status: inv.status ?? "open",
        pdfUrl: inv.invoice_pdf ?? null,
        hostedUrl: inv.hosted_invoice_url ?? null,
      }));
    return NextResponse.json({ invoices, purchases });
  } catch (error) {
    console.error("[billing/invoices] list failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ invoices: [], purchases, error: "Couldn't load invoices right now." });
  }
}
