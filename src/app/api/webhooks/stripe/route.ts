import { clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { ADMIN_EVENTS, logAdminEvent } from "@/lib/admin-log";
import { commissionCentsFromPayment } from "@/lib/affiliate-commission";
import { fulfillCreditPurchase, isCreditPurchase, reverseCreditPurchase } from "@/lib/credits";
import { sendProUpgradeEmail } from "@/lib/emails";
import { readTextWithLimit } from "@/lib/security/request-size";
import { shouldCreditAffiliateCommission } from "@/lib/stripe-mode";
import {
  checkoutSessionIsPaidSubscription,
  clerkUserIdFromCheckoutSession,
  stripeCustomerIdFromCheckoutSession,
} from "@/lib/stripe-checkout";
import { getStripe } from "@/lib/stripe";
import { upsertProSubscription } from "@/lib/subscription-db";
import { supabaseServer } from "@/lib/supabase/server";

const MAX_STRIPE_WEBHOOK_BYTES = 256 * 1024;

async function intervalFromCheckoutSession(
  stripe: Stripe,
  session: Stripe.Checkout.Session,
): Promise<"month" | "year" | "unknown"> {
  try {
    if (session.subscription) {
      const subId =
        typeof session.subscription === "string" ? session.subscription : session.subscription.id;
      const sub = await stripe.subscriptions.retrieve(subId, { expand: ["items.data.price"] });
      const interval = sub.items.data[0]?.price?.recurring?.interval;
      if (interval === "month") return "month";
      if (interval === "year") return "year";
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown";
    console.warn("[stripe webhook] interval lookup:", msg);
  }
  return "unknown";
}

async function sendProUpgradeEmailForUser(
  stripe: Stripe,
  userId: string,
  session: Stripe.Checkout.Session,
): Promise<void> {
  try {
    const { data: existing } = await supabaseServer
      .from("subscriptions")
      .select("pro_email_sent_at")
      .eq("user_id", userId)
      .maybeSingle();

    if (existing?.pro_email_sent_at) {
      return;
    }

    let email = session.customer_details?.email ?? null;
    let firstName: string | undefined;

    try {
      const client = await clerkClient();
      const user = await client.users.getUser(userId);
      firstName = user.firstName?.trim() || undefined;
      if (!email) {
        const primaryId = user.primaryEmailAddressId;
        email =
          user.emailAddresses.find((e) => e.id === primaryId)?.emailAddress ??
          user.emailAddresses[0]?.emailAddress ??
          null;
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "clerk-lookup-failed";
      console.warn("[stripe webhook] clerk user lookup:", msg);
    }

    if (!email) {
      return;
    }

    const interval = await intervalFromCheckoutSession(stripe, session);
    const result = await sendProUpgradeEmail(email, {
      interval,
      firstName,
    });

    if (!result.ok) {
      return;
    }

    await logAdminEvent("info", ADMIN_EVENTS.PRO_EMAIL_SENT, {
      user_id: userId,
      interval,
    });

    const { error } = await supabaseServer
      .from("subscriptions")
      .update({ pro_email_sent_at: new Date().toISOString() })
      .eq("user_id", userId);
    if (error) {
      console.warn("[stripe webhook] mark pro email sent failed:", error.message);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown";
    console.warn("[stripe webhook] sendProUpgradeEmail:", msg);
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Map a Stripe billing interval to our app plan tier. */
function planFromInterval(
  interval: "month" | "year" | "unknown" | undefined
): "pro" | "annual" {
  return interval === "year" ? "annual" : "pro";
}

/** Read the plan tier from a Stripe subscription's recurring interval. */
function planFromSubscription(sub: Stripe.Subscription): "pro" | "annual" {
  const interval = sub.items?.data?.[0]?.price?.recurring?.interval;
  return interval === "year" ? "annual" : "pro";
}

async function setPlanPro(
  userId: string,
  stripeCustomerId: string | null,
  plan: "pro" | "annual" = "pro"
) {
  const result = await upsertProSubscription(userId, stripeCustomerId, plan);
  if (!result.ok) {
    console.error("[stripe webhook] subscriptions upsert:", result.message);
    if (result.message.toLowerCase().includes("stripe_customer_id")) {
      console.warn("[stripe webhook] run supabase/step5_stripe_portal.sql to add stripe_customer_id column");
    }
    return NextResponse.json({ error: "Could not update subscription in database." }, { status: 500 });
  }
  return null;
}

async function setPlanFree(userId: string) {
  const { error } = await supabaseServer
    .from("subscriptions")
    .update({
      plan: "free",
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);

  if (error) {
    console.error("[stripe webhook] set free:", error.message);
    return NextResponse.json({ error: "Could not update subscription in database." }, { status: 500 });
  }
  return null;
}

export async function POST(req: Request) {
  const stripe = getStripe();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!stripe || !webhookSecret) {
    console.error("[stripe webhook] STRIPE_WEBHOOK_SECRET or STRIPE_SECRET_KEY is not set");
    return NextResponse.json(
      { error: "Webhook not configured." },
      { status: 500 }
    );
  }

  const bodyResult = await readTextWithLimit(req, MAX_STRIPE_WEBHOOK_BYTES);
  if (!bodyResult.ok) return bodyResult.response;
  const body = bodyResult.data;
  const sig = req.headers.get("stripe-signature");
  if (!sig) {
    return NextResponse.json({ error: "Missing Stripe-Signature header." }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, webhookSecret);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid payload";
    console.warn("[stripe webhook] signature check failed:", msg);
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }

  // Stripe delivers events at-least-once and retries on errors, so the same
  // event can arrive twice. Claim the event id first; a repeat is a no-op.
  const claim = await claimStripeEvent(event);
  if (claim === "duplicate") {
    return NextResponse.json({ received: true, duplicate: true });
  }

  const errorResponse = await (async (): Promise<NextResponse | null> => {

  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const session = event.data.object as Stripe.Checkout.Session;
    if (isCreditPurchase(session)) {
      // One-time token pack: grant bonus credits once (the success page may already have).
      const result = await fulfillCreditPurchase(session);
      if (result.status === "error") {
        return NextResponse.json({ error: "Could not record credit purchase." }, { status: 500 });
      }
      return null;
    }
  }

  // Token pack refunded or charged back: take the tokens back (anti-abuse).
  if (event.type === "charge.refunded" || event.type === "charge.dispute.created") {
    try {
      let paymentIntentId: string | null = null;
      let returnedCents = 0;
      if (event.type === "charge.refunded") {
        const charge = event.data.object as Stripe.Charge;
        const previous = (event.data.previous_attributes as { amount_refunded?: number } | undefined)?.amount_refunded ?? 0;
        paymentIntentId = typeof charge.payment_intent === "string" ? charge.payment_intent : (charge.payment_intent?.id ?? null);
        returnedCents = Math.max(0, (charge.amount_refunded ?? 0) - previous);
      } else {
        const dispute = event.data.object as Stripe.Dispute;
        paymentIntentId =
          typeof dispute.payment_intent === "string" ? dispute.payment_intent : (dispute.payment_intent?.id ?? null);
        returnedCents = dispute.amount ?? 0;
      }
      const result = await reverseCreditPurchase(
        stripe,
        paymentIntentId,
        returnedCents,
        event.type === "charge.refunded" ? "refund" : "dispute"
      );
      if (result) {
        await logAdminEvent("warn", "token pack reversed", {
          eventType: event.type,
          paymentIntentId,
          removedTokens: result.removed,
        });
      }
    } catch (e) {
      console.error("[stripe webhook] credit reversal failed:", e instanceof Error ? e.message : "unknown");
      return NextResponse.json({ error: "Could not reverse credits." }, { status: 500 });
    }
    return null;
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const userId = clerkUserIdFromCheckoutSession(session);

    if (userId && checkoutSessionIsPaidSubscription(session)) {
      const cid = stripeCustomerIdFromCheckoutSession(session);
      const interval = await intervalFromCheckoutSession(stripe, session);
      const errRes = await setPlanPro(userId, cid, planFromInterval(interval));
      if (errRes) {
        return errRes;
      }

      // Send the "Welcome to Pro" thank you email (deduped via subscriptions.pro_email_sent_at).
      await sendProUpgradeEmailForUser(stripe, userId, session);

      const amountTotal = session.amount_total ?? 0;
      const commission = commissionCentsFromPayment(amountTotal);
      const creditCommission = shouldCreditAffiliateCommission(event.livemode);

      if (commission > 0 && creditCommission) {
        const { error: convErr } = await supabaseServer.rpc("record_affiliate_first_conversion", {
          p_lead_user_id: userId,
          p_commission_cents: commission,
          p_is_test: false,
        });
        if (convErr) {
          console.warn("[stripe webhook] affiliate commission:", convErr.message);
        }
      } else if (commission > 0 && !creditCommission) {
        console.info("[stripe webhook] affiliate commission skipped (Stripe test / non-live)", {
          livemode: event.livemode,
          userId,
          commissionCents: commission,
        });
      }
    }
  }

  async function resolveUserIdFromSubscription(sub: Stripe.Subscription): Promise<string | undefined> {
    if (sub.metadata?.clerk_user_id) {
      return sub.metadata.clerk_user_id;
    }
    const cid =
      typeof sub.customer === "string" ? sub.customer : sub.customer?.id ?? null;
    if (!cid) {
      return undefined;
    }
    const { data: row } = await supabaseServer
      .from("subscriptions")
      .select("user_id")
      .eq("stripe_customer_id", cid)
      .maybeSingle();
    return row?.user_id ?? undefined;
  }

  if (event.type === "customer.subscription.deleted") {
    const sub = event.data.object as Stripe.Subscription;
    const userId = await resolveUserIdFromSubscription(sub);
    if (userId) {
      const errRes = await setPlanFree(userId);
      if (errRes) {
        return errRes;
      }
    }
  }

  if (event.type === "customer.subscription.updated") {
    const payloadSub = event.data.object as Stripe.Subscription;
    // Events can arrive out of order (an old "active" after a newer "canceled").
    // Always act on the subscription's CURRENT state from Stripe, not the payload.
    let sub = payloadSub;
    try {
      sub = await stripe.subscriptions.retrieve(payloadSub.id);
    } catch (e) {
      console.warn(
        "[stripe webhook] subscription.updated retrieve failed, using payload:",
        e instanceof Error ? e.message : "unknown"
      );
    }
    const userId = await resolveUserIdFromSubscription(sub);
    if (userId) {
      const cid = typeof sub.customer === "string" ? sub.customer : sub.customer?.id ?? null;
      const isActive = sub.status === "active" || sub.status === "trialing";
      // past_due = a renewal payment failed and Stripe is retrying (Smart Retries).
      // We deliberately KEEP Pro access during retries; Stripe moves the sub to
      // "unpaid" or "canceled" (handled below / subscription.deleted) if they all fail.
      if (sub.status === "past_due") {
        console.info("[stripe webhook] subscription past_due, keeping plan", { userId, subId: sub.id });
      }
      const isCanceledOrUnpaid =
        sub.status === "canceled" || sub.status === "unpaid" || sub.status === "incomplete_expired";

      if (isActive && !sub.cancel_at_period_end) {
        const errRes = await setPlanPro(userId, cid, planFromSubscription(sub));
        if (errRes) {
          return errRes;
        }
      } else if (isCanceledOrUnpaid) {
        const errRes = await setPlanFree(userId);
        if (errRes) {
          return errRes;
        }
      }
    }
  }

  if (event.type === "invoice.paid") {
    const invoice = event.data.object as Stripe.Invoice & {
      subscription?: string | Stripe.Subscription | null;
    };
    // API 2025-03+ moved the subscription to invoice.parent.subscription_details.
    // Older webhook API versions still send invoice.subscription — support both.
    const subRef =
      invoice.parent?.subscription_details?.subscription ?? invoice.subscription ?? null;
    const subId = typeof subRef === "string" ? subRef : subRef?.id ?? null;
    if (!subId) {
      console.warn("[stripe webhook] invoice.paid without a subscription", { invoiceId: invoice.id });
    }
    if (subId) {
      try {
        const sub = await stripe.subscriptions.retrieve(subId);
        const userId = await resolveUserIdFromSubscription(sub);
        if (userId && (sub.status === "active" || sub.status === "trialing")) {
          const cid = typeof sub.customer === "string" ? sub.customer : sub.customer?.id ?? null;
          const errRes = await setPlanPro(userId, cid, planFromSubscription(sub));
          if (errRes) {
            return errRes;
          }
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : "unknown";
        console.warn("[stripe webhook] invoice.paid retrieve:", msg);
      }
    }
  }

    return null;
  })();

  if (errorResponse) {
    // Let Stripe's retry process this event again.
    if (claim === "claimed") await releaseStripeEvent(event.id);
    return errorResponse;
  }
  return NextResponse.json({ received: true });
}

type ClaimResult = "claimed" | "duplicate" | "unavailable";

/** Record the event id; "duplicate" if we've already processed it. */
async function claimStripeEvent(event: Stripe.Event): Promise<ClaimResult> {
  const { error } = await supabaseServer
    .from("stripe_webhook_events")
    .insert({ id: event.id, type: event.type, livemode: event.livemode });
  if (!error) return "claimed";
  if (error.code === "23505") {
    console.info("[stripe webhook] duplicate event skipped", { id: event.id, type: event.type });
    return "duplicate";
  }
  // Table missing or DB hiccup: process anyway (handlers are idempotent-ish), but log it.
  console.warn("[stripe webhook] could not record event id:", error.message);
  return "unavailable";
}

async function releaseStripeEvent(eventId: string) {
  const { error } = await supabaseServer.from("stripe_webhook_events").delete().eq("id", eventId);
  if (error) console.warn("[stripe webhook] could not release event id:", error.message);
}
