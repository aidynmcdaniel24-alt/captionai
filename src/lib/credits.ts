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
