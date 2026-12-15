import { NextResponse } from "next/server";
import { fulfillCreditPurchase } from "@/lib/credits";
import { RATE_LIMITS, rateLimitByUserDurable, requireUser } from "@/lib/security/api-guard";
import { readJsonWithLimit, REQUEST_SIZE_LIMITS } from "@/lib/security/request-size";
import { getStripe } from "@/lib/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Called by the Usage page after Stripe redirects back. Looks the session up
 * on Stripe (never trusts the browser), checks it belongs to this user and is
 * paid, then grants the tokens once. The webhook does the same, so whichever
 * runs first wins and the other is a no-op.
 */
export async function POST(req: Request) {
  const authResult = await requireUser(req, "credits:confirm");
  if (!authResult.ok) return authResult.response;
  const { userId } = authResult;

  const rateLimited = await rateLimitByUserDurable(userId, "credits:confirm", RATE_LIMITS.generalApi);
  if (rateLimited) return rateLimited;

  const bodyResult = await readJsonWithLimit<{ sessionId?: unknown }>(req, REQUEST_SIZE_LIMITS.default);
  if (!bodyResult.ok) return bodyResult.response;
  const sessionId = bodyResult.data.sessionId;
  if (typeof sessionId !== "string" || !/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sessionId)) {
    return NextResponse.json({ error: "Invalid checkout session." }, { status: 400 });
  }

  const stripe = getStripe();
  if (!stripe) return NextResponse.json({ error: "Payments are temporarily unavailable." }, { status: 500 });

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const owner = session.metadata?.clerk_user_id ?? session.client_reference_id;
    if (owner !== userId) {
      return NextResponse.json({ error: "This purchase belongs to a different account." }, { status: 403 });
    }
    const result = await fulfillCreditPurchase(session);
    if (result.status === "granted" || result.status === "already") {
      return NextResponse.json({ ok: true, tokens: result.tokens, alreadyAdded: result.status === "already" });
    }
    if (result.status === "unpaid") {
      return NextResponse.json({ ok: false, pending: true, error: "Payment is still processing. Check back in a minute." }, { status: 202 });
    }
    return NextResponse.json({ error: "Could not add these credits. Contact support if you were charged." }, { status: 400 });
  } catch (error) {
    console.error("[credits/confirm] failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Could not confirm the purchase. Try again in a moment." }, { status: 500 });
  }
}
