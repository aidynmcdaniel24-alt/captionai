import "server-only";

import type Stripe from "stripe";
import { supabaseServer } from "@/lib/supabase/server";
import { creditPack } from "@/lib/tokens-shared";

export type FulfillResult =
  | { status: "granted" | "already"; tokens: number; userId: string }
  | { status: "not_credits" | "unpaid" | "invalid" | "error" };

/** True when a Checkout Session is one of our token-pack purchases. */
export function isCreditPurchase(session: Stripe.Checkout.Session): boolean {
  return session.mode === "payment" && session.metadata?.kind === "credits";
}

/**
 * Grant the tokens for a paid token-pack Checkout Session, exactly once.
 * Called by the Stripe webhook and by the success page (whichever is first).
 * The pack's token count and price come from our own list, never from the
 * session metadata, so a tampered session can't mint extra tokens.
 */
export async function fulfillCreditPurchase(session: Stripe.Checkout.Session): Promise<FulfillResult> {
  if (!isCreditPurchase(session)) return { status: "not_credits" };
  if (session.payment_status !== "paid") return { status: "unpaid" };

  const pack = creditPack(session.metadata?.pack);
  const userId = session.metadata?.clerk_user_id ?? session.client_reference_id ?? "";
  if (!pack || !/^user_[A-Za-z0-9]{10,64}$/.test(userId)) {
    console.warn("[credits] invalid purchase session", { id: session.id, pack: session.metadata?.pack });
    return { status: "invalid" };
  }
  if ((session.amount_total ?? 0) < pack.priceCents) {
    console.warn("[credits] amount below pack price", { id: session.id, amount: session.amount_total });
    return { status: "invalid" };
  }

  const { data, error } = await supabaseServer.rpc("usage_record_purchase", {
    p_session_id: session.id,
    p_user_id: userId,
    p_pack: pack.id,
    p_tokens: pack.tokens,
    p_amount_cents: session.amount_total ?? pack.priceCents,
    p_livemode: session.livemode,
  });
  if (error) {
    console.error("[credits] record purchase failed:", error.message);
    return { status: "error" };
  }
  return { status: data === true ? "granted" : "already", tokens: pack.tokens, userId };
}

/**
 * Take back token-pack credits when the payment is refunded or disputed,
 * so "buy, spend, then refund/chargeback" can't be used to get free tokens.
 * Removes tokens in proportion to the money returned (never below 0) and
 * logs it. Tokens already spent can't be recovered; the log flags the user.
 */
export async function reverseCreditPurchase(
  stripe: Stripe,
  paymentIntentId: string | null,
  returnedCents: number,
  reason: "refund" | "dispute"
): Promise<{ removed: number } | null> {
  if (!paymentIntentId || returnedCents <= 0) return null;
  const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
  if (pi.metadata?.kind !== "credits") return null;

  const pack = creditPack(pi.metadata.pack);
  const userId = pi.metadata.clerk_user_id ?? "";
  if (!pack || !/^user_[A-Za-z0-9]{10,64}$/.test(userId)) return null;

  const paid = pi.amount_received || pi.amount || pack.priceCents;
  const tokensToRemove = Math.min(pack.tokens, Math.ceil((pack.tokens * returnedCents) / paid));

  // Compare-and-set so a concurrent spend can't be overwritten.
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data } = await supabaseServer
      .from("bonus_credits")
      .select("balance")
      .eq("user_id", userId)
      .maybeSingle<{ balance: number }>();
    const current = data?.balance ?? 0;
    const next = Math.max(0, current - tokensToRemove);
    const { data: updated, error } = await supabaseServer
      .from("bonus_credits")
      .update({ balance: next, updated_at: new Date().toISOString(), note: `reversed (${reason})` })
      .eq("user_id", userId)
      .eq("balance", current)
      .select("balance");
    if (error) {
      console.error("[credits] reverse failed:", error.message);
      return null;
    }
    if ((updated?.length ?? 0) > 0 || !data) {
      const removed = current - next;
      console.warn("[credits] token pack reversed", { userId, reason, removed, shortfall: tokensToRemove - removed });
      return { removed };
    }
  }
  console.error("[credits] reverse gave up after retries", { userId });
  return null;
}
