import { currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { isClerkAdminUser } from "@/lib/admin";
import { getAppUrl } from "@/lib/get-app-url";
import { RATE_LIMITS, rateLimitByUserDurable, requireUser } from "@/lib/security/api-guard";
import { readJsonWithLimit, REQUEST_SIZE_LIMITS } from "@/lib/security/request-size";
import { getStripe } from "@/lib/stripe";
import { CHECKOUT_PAUSED_MESSAGE, isCheckoutPaused } from "@/lib/stripe-mode";
import { supabaseServer } from "@/lib/supabase/server";
import { creditPack } from "@/lib/tokens-shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Start a Stripe Checkout for a one-time token pack. Body: { pack: "small" | "medium" | "large" }. */
export async function POST(req: Request) {
  const authResult = await requireUser(req, "credits:checkout");
  if (!authResult.ok) return authResult.response;
  const { userId } = authResult;

  const rateLimited = await rateLimitByUserDurable(userId, "credits:checkout", RATE_LIMITS.generalApi);
  if (rateLimited) return rateLimited;

  if (isCheckoutPaused(isClerkAdminUser(userId))) {
    return NextResponse.json({ error: CHECKOUT_PAUSED_MESSAGE, paused: true }, { status: 409 });
  }

  const bodyResult = await readJsonWithLimit<{ pack?: unknown }>(req, REQUEST_SIZE_LIMITS.default);
  if (!bodyResult.ok) return bodyResult.response;
  const pack = creditPack(bodyResult.data.pack);
  if (!pack) {
    return NextResponse.json({ error: "Pick a token pack." }, { status: 400 });
  }

  const stripe = getStripe();
  if (!stripe) {
    console.error("[credits/checkout] Stripe not configured");
    return NextResponse.json({ error: "Checkout is temporarily unavailable. Please try again later." }, { status: 500 });
  }

  const user = await currentUser();
  const email = user?.primaryEmailAddress?.emailAddress ?? user?.emailAddresses?.[0]?.emailAddress;
  const { data: subRow } = await supabaseServer
    .from("subscriptions")
    .select("stripe_customer_id")
    .eq("user_id", userId)
    .maybeSingle();
  const customerId = subRow?.stripe_customer_id?.trim();
  const baseUrl = getAppUrl(req);

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: pack.priceCents,
            product_data: {
              name: `CaptionAI ${pack.label}`,
              description: "Bonus tokens, used before your plan limits. They don't expire.",
            },
          },
        },
      ],
      success_url: `${baseUrl}/settings/usage?credits=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/settings/usage?credits=cancel`,
      client_reference_id: userId,
      metadata: { kind: "credits", pack: pack.id, clerk_user_id: userId },
      payment_intent_data: { metadata: { kind: "credits", pack: pack.id, clerk_user_id: userId } },
      ...(customerId ? { customer: customerId } : email ? { customer_email: email } : {}),
    });

    if (!session.url) {
      return NextResponse.json({ error: "Checkout is temporarily unavailable. Please try again later." }, { status: 500 });
    }
    return NextResponse.json({ url: session.url });
  } catch (error) {
    const e = error as { type?: string; code?: string; message?: string };
    console.error("[credits/checkout] Stripe session create failed", { type: e?.type, code: e?.code, message: e?.message });
    return NextResponse.json({ error: "Checkout is temporarily unavailable. Please try again later." }, { status: 500 });
  }
}
