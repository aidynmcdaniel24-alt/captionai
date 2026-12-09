# Clerk production keys + custom domain — checklist

Status: **waiting on the domain purchase.** Nothing here is done yet.
Today the site runs on Clerk **development** keys (`sk_test_`/`pk_test_`, "Development mode" badge on sign-in).
Dev instances have low user caps and are not meant for real customers.

Replace `yourdomain.com` below with the domain you buy.

## 1. Buy the domain
- [ ] Buy `yourdomain.com` (any registrar: Cloudflare, Namecheap, Porkbun, Vercel Domains).

## 2. Point the domain at Vercel
- [ ] Vercel → captionai → Settings → Domains → Add `yourdomain.com` and `www.yourdomain.com`.
- [ ] Add the DNS records Vercel shows at your registrar (A / CNAME).
- [ ] Wait for "Valid Configuration" on both. Choose which one redirects to the other.

## 3. Create the Clerk production instance
- [ ] Clerk dashboard → your app → switch to **Production** → "Create production instance" (clone settings from development).
- [ ] Domain: enter `yourdomain.com`.
- [ ] Add the DNS records Clerk lists (usually 5 CNAMEs: `clerk`, `accounts`, `clkmail`, `clk._domainkey`, `clk2._domainkey`) at your registrar.
- [ ] Wait until Clerk shows every record as verified, then **Deploy certificates**.

## 4. Google sign-in (production needs your own OAuth app)
- [ ] Google Cloud Console → create an OAuth client (Web).
- [ ] Authorized redirect URI: copy it from Clerk → Production → SSO connections → Google.
- [ ] Paste the Google Client ID + Secret into Clerk (Production) → Google.
- [ ] Publish the Google OAuth consent screen (otherwise only test users can sign in).

## 5. Clerk webhook (production)
- [ ] Clerk (Production) → Webhooks → Add endpoint: `https://yourdomain.com/api/webhooks/clerk`, same events as the dev endpoint.
- [ ] Copy its signing secret for step 6.

## 6. Vercel environment variables (Production only — keep Preview on dev keys)
Paste these yourself; never share them in chat.
- [ ] `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` → `pk_live_...`
- [ ] `CLERK_SECRET_KEY` → `sk_live_...`
- [ ] `CLERK_WEBHOOK_SECRET` → the production webhook secret from step 5
- [ ] `NEXT_PUBLIC_APP_URL` → `https://yourdomain.com`
- [ ] Check `CLERK_ADMIN_USER_ID`: production users get **new user IDs**, so set it to your new production user ID after you sign up once (or rely on `CLERK_ADMIN_EMAIL`).

## 7. Code changes (I'll do these on a branch when the domain exists)
- [ ] `src/lib/site-url.ts` — default site URL `captionai-phi.vercel.app` → `yourdomain.com`.
- [ ] `src/proxy.ts` — allowed origin list: add `https://yourdomain.com` (keep the vercel.app one until the switch is done).
- [ ] `src/lib/emails.ts` — fallback `https://captionai.app` → `https://yourdomain.com` (`captionai.app` may not be yours).
- [ ] Sitemap / robots / canonical URLs, if they use the old host.

## 8. Other services that store the URL
- [ ] Stripe (live mode) → webhook endpoint `https://yourdomain.com/api/webhooks/stripe` + its `STRIPE_WEBHOOK_SECRET`.
- [ ] Stripe → checkout success/cancel URLs come from the app (`getAppUrl`), so they follow `NEXT_PUBLIC_APP_URL`.
- [ ] Supabase → Authentication → URL configuration (only if Supabase auth is ever used; the app uses Clerk).
- [ ] Email sender domain (SPF/DKIM) if transactional emails should come from `@yourdomain.com`.

## 9. Switch over + test
- [ ] Redeploy production.
- [ ] Sign up with a new email → lands on Dashboard, no "Development mode" badge.
- [ ] Sign in with Google.
- [ ] Generate a caption → appears in History.
- [ ] Upgrade with a Stripe **test** card on a preview first; only then enable live keys.
- [ ] Existing dev-instance users must sign up again (dev and production user lists are separate).
