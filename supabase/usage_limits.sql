-- Claude-style usage limits: a 5-hour session limit + a weekly limit per plan,
-- bonus credits that are spent first, and a per-tool spend log for the
-- usage breakdown. Server-only (service role): RLS on, no policies, and the
-- functions are not callable by anon/authenticated.
--
-- Safe to run more than once.

begin;

-- One row per user: the current session and week windows.
create table if not exists public.usage_windows (
  user_id text primary key,
  session_start timestamptz,          -- null = no session running (starts on first spend)
  session_used int not null default 0,
  week_start timestamptz,             -- weekly anchor; advances in whole weeks
  week_used int not null default 0,
  updated_at timestamptz not null default now()
);

-- Every spend, for the per-tool breakdown and for refunds.
create table if not exists public.token_events (
  id bigint generated always as identity primary key,
  user_id text not null,
  tool text not null,
  cost int not null check (cost >= 0),
  source text not null check (source in ('plan', 'bonus')),
  created_at timestamptz not null default now()
);
create index if not exists token_events_user_time_idx
  on public.token_events (user_id, created_at desc);

-- Bonus credits (promos, referrals, comps). Used before plan limits.
create table if not exists public.bonus_credits (
  user_id text primary key,
  balance int not null default 0 check (balance >= 0),
  expires_at timestamptz,
  note text,
  updated_at timestamptz not null default now()
);

alter table public.usage_windows enable row level security;
alter table public.token_events enable row level security;
alter table public.bonus_credits enable row level security;

-- Spend tokens atomically. Bonus credits first; otherwise both the session and
-- the week limit must have room. NULL limits = unlimited (admins).
-- Returns jsonb: { ok, blocked?, event_id?, source?, session_start, session_used,
--                  week_start, week_used, bonus_balance, bonus_expires_at }
create or replace function public.usage_spend(
  p_user_id text,
  p_tool text,
  p_cost int,
  p_session_limit int,
  p_week_limit int,
  p_session_seconds int default 18000,
  p_week_seconds int default 604800
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w public.usage_windows%rowtype;
  v_now timestamptz := now();
  v_cost int := greatest(coalesce(p_cost, 0), 0);
  v_source text := 'plan';
  v_event bigint;
  v_bonus int := 0;
  v_bonus_exp timestamptz;
  v_blocked text := null;
begin
  insert into public.usage_windows (user_id) values (p_user_id)
    on conflict (user_id) do nothing;
  select * into w from public.usage_windows where user_id = p_user_id for update;

  -- Roll the session: it ends 5 hours after it started.
  if w.session_start is not null
     and v_now >= w.session_start + make_interval(secs => p_session_seconds) then
    w.session_start := null;
    w.session_used := 0;
  end if;

  -- Roll the week: keep the user's weekly anchor, advance in whole weeks.
  if w.week_start is not null
     and v_now >= w.week_start + make_interval(secs => p_week_seconds) then
    w.week_start := w.week_start + make_interval(
      secs => p_week_seconds * floor(extract(epoch from (v_now - w.week_start)) / p_week_seconds)
    );
    w.week_used := 0;
  end if;

  select balance, expires_at into v_bonus, v_bonus_exp
    from public.bonus_credits where user_id = p_user_id for update;
  v_bonus := coalesce(v_bonus, 0);
  if v_bonus_exp is not null and v_bonus_exp <= v_now then
    v_bonus := 0;
  end if;

  if v_cost > 0 and v_bonus >= v_cost then
    update public.bonus_credits
       set balance = v_bonus - v_cost, updated_at = v_now
     where user_id = p_user_id;
    v_bonus := v_bonus - v_cost;
    v_source := 'bonus';
  else
    if p_session_limit is not null and w.session_used + v_cost > p_session_limit then
      v_blocked := 'session';
    elsif p_week_limit is not null and w.week_used + v_cost > p_week_limit then
      v_blocked := 'week';
    end if;

    if v_blocked is null then
      w.session_used := w.session_used + v_cost;
      w.week_used := w.week_used + v_cost;
      if w.session_start is null then w.session_start := v_now; end if;
      if w.week_start is null then w.week_start := v_now; end if;
    end if;
  end if;

  update public.usage_windows
     set session_start = w.session_start,
         session_used = w.session_used,
         week_start = w.week_start,
         week_used = w.week_used,
         updated_at = v_now
   where user_id = p_user_id;

  if v_blocked is null then
    insert into public.token_events (user_id, tool, cost, source)
      values (p_user_id, left(coalesce(p_tool, 'unknown'), 64), v_cost, v_source)
      returning id into v_event;
  end if;

  return jsonb_build_object(
    'ok', v_blocked is null,
    'blocked', v_blocked,
    'event_id', v_event,
    'source', v_source,
    'session_start', w.session_start,
    'session_used', w.session_used,
    'week_start', w.week_start,
    'week_used', w.week_used,
    'bonus_balance', v_bonus,
    'bonus_expires_at', v_bonus_exp
  );
end;
$$;

-- Give a spend back (the AI call failed after we charged).
create or replace function public.usage_refund(p_user_id text, p_event_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.token_events%rowtype;
begin
  select * into e from public.token_events
   where id = p_event_id and user_id = p_user_id
   for update;
  if not found then
    return;
  end if;

  if e.source = 'bonus' then
    update public.bonus_credits
       set balance = balance + e.cost, updated_at = now()
     where user_id = p_user_id;
  else
    update public.usage_windows
       set session_used = case
             when session_start is not null and e.created_at >= session_start
             then greatest(0, session_used - e.cost) else session_used end,
           week_used = case
             when week_start is not null and e.created_at >= week_start
             then greatest(0, week_used - e.cost) else week_used end,
           updated_at = now()
     where user_id = p_user_id;
  end if;

  delete from public.token_events where id = p_event_id;
end;
$$;

-- Add bonus credits (admin comps, promos). Expiry is optional.
create or replace function public.usage_grant_bonus(
  p_user_id text,
  p_amount int,
  p_expires_at timestamptz default null,
  p_note text default null
)
returns int
language sql
security definer
set search_path = public
as $$
  insert into public.bonus_credits (user_id, balance, expires_at, note)
  values (p_user_id, greatest(p_amount, 0), p_expires_at, p_note)
  on conflict (user_id) do update
    set balance = case
          when public.bonus_credits.expires_at is not null
           and public.bonus_credits.expires_at <= now()
          then greatest(p_amount, 0)
          else public.bonus_credits.balance + greatest(p_amount, 0) end,
        expires_at = excluded.expires_at,
        note = coalesce(excluded.note, public.bonus_credits.note),
        updated_at = now()
  returning balance;
$$;

revoke all on function public.usage_spend(text, text, int, int, int, int, int) from public, anon, authenticated;
revoke all on function public.usage_refund(text, bigint) from public, anon, authenticated;
revoke all on function public.usage_grant_bonus(text, int, timestamptz, text) from public, anon, authenticated;
grant execute on function public.usage_spend(text, text, int, int, int, int, int) to service_role;
grant execute on function public.usage_refund(text, bigint) to service_role;
grant execute on function public.usage_grant_bonus(text, int, timestamptz, text) to service_role;

commit;
