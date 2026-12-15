-- One-time token pack purchases (Stripe Checkout, mode=payment).
-- Each Stripe Checkout Session can grant credits once: the webhook and the
-- success page both call usage_record_purchase, and the primary key makes the
-- second call a no-op. Server-only: RLS on, no policies, not callable by
-- anon/authenticated. Needs usage_limits.sql first. Safe to run more than once.

begin;

create table if not exists public.credit_purchases (
  stripe_session_id text primary key,
  user_id text not null,
  pack text not null,
  tokens int not null check (tokens > 0),
  amount_cents int not null check (amount_cents >= 0),
  livemode boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists credit_purchases_user_idx on public.credit_purchases (user_id, created_at desc);

alter table public.credit_purchases enable row level security;

-- Returns true when this call granted the tokens, false if the session was already recorded.
create or replace function public.usage_record_purchase(
  p_session_id text,
  p_user_id text,
  p_pack text,
  p_tokens int,
  p_amount_cents int,
  p_livemode boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.credit_purchases (stripe_session_id, user_id, pack, tokens, amount_cents, livemode)
  values (p_session_id, p_user_id, p_pack, p_tokens, p_amount_cents, p_livemode)
  on conflict (stripe_session_id) do nothing;

  if not found then
    return false;
  end if;

  -- Purchased credits don't expire.
  insert into public.bonus_credits (user_id, balance, expires_at, note)
  values (p_user_id, p_tokens, null, 'purchased')
  on conflict (user_id) do update
    set balance = case
          when public.bonus_credits.expires_at is not null
           and public.bonus_credits.expires_at <= now()
          then p_tokens
          else public.bonus_credits.balance + p_tokens end,
        expires_at = null,
        note = 'purchased',
        updated_at = now();

  return true;
end;
$$;

revoke all on function public.usage_record_purchase(text, text, text, int, int, boolean) from public, anon, authenticated;
grant execute on function public.usage_record_purchase(text, text, text, int, int, boolean) to service_role;

commit;
