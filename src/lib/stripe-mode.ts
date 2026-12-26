/** True when the server Stripe secret key is a test key (sk_test_…). */
export function isStripeTestSecretKey(secretKey: string | undefined): boolean {
  const key = secretKey?.trim() ?? "";
  return key.startsWith("sk_test_");
}

export const CHECKOUT_PAUSED_MESSAGE =
  "Paid plans and token packs aren't open yet. You can keep using the free plan in the meantime.";

/**
 * On the public site, a test key would let anyone "pay" with Stripe's published
 * test card and get a real upgrade. Only admins may check out until live keys
 * are set. Previews and local dev are unaffected.
 */
export function isCheckoutPaused(isAdmin: boolean): boolean {
  if (isAdmin || process.env.VERCEL_ENV !== "production") return false;
  return isStripeTestSecretKey(process.env.STRIPE_SECRET_KEY);
}

/** Affiliate commission must never be credited for Stripe test / non-live events. */
export function shouldCreditAffiliateCommission(livemode: boolean, secretKey?: string): boolean {
  if (!livemode) {
    return false;
  }
  if (isStripeTestSecretKey(secretKey ?? process.env.STRIPE_SECRET_KEY)) {
    return false;
  }
  return true;
}
