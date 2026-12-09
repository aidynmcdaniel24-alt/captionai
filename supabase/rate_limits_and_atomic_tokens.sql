-- CaptionAI — durable rate limits + atomic token spending.
-- Paste into Supabase → SQL Editor → Run. Safe to re-run.
--
-- 1) rate_limit_hit: per-minute limits stored in Postgres, so they survive
--    Vercel cold starts and are shared by every serverless instance.
-- 2) spend_tokens / refund_tokens: check-and-spend in ONE statement, so two
--    requests at the same moment can't both pass the daily limit.

begin;

-- ── Durable rate limits ─────────────────────────────────────────────────────
create table if not exists public.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  count int not null default 0
);

alter table public.rate_limits enable row level security;

create index if not exists rate_limits_window_start_idx
  on public.rate_limits (window_start);

create or replace function public.rate_limit_hit(
  p_key text,
  p_window_seconds int,
  p_max int
)
returns table (allowed boolean, hits int, retry_after int)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
  v_start timestamptz;
begin
  insert into public.rate_limits as r (key, window_start, count)
  values (p_key, now(), 1)
  on conflict (key) do update set
    window_start = case
      when r.window_start + make_interval(secs => p_window_seconds) <= now() then now()
      else r.window_start
    end,
    count = case
      when r.window_start + make_interval(secs => p_window_seconds) <= now() then 1
      else r.count + 1
    end
  returning r.count, r.window_start into v_count, v_start;

  allowed := v_count <= p_max;
  hits := v_count;
  retry_after := greatest(
    1,
    ceil(extract(epoch from (v_start + make_interval(secs => p_window_seconds) - now())))::int
  );
  return next;
end;
$$;

-- Old rows are harmless, but keep the table small: remove windows older than a day.
create or replace function public.rate_limits_cleanup()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.rate_limits where window_start < now() - interval '1 day';
$$;

-- ── Atomic token spending ───────────────────────────────────────────────────
-- Returns the new "tokens used today", or NULL when the spend would go over
-- p_limit (nothing is written in that case). p_limit NULL = no cap.
create or replace function public.spend_tokens(
  p_user_id text,
  p_date date,
  p_cost int,
  p_limit int
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if p_cost <= 0 then
    select count into v_count from public.usage where user_id = p_user_id and date = p_date;
    return coalesce(v_count, 0);
  end if;

  if p_limit is not null and p_cost > p_limit then
    return null;
  end if;

  insert into public.usage as u (user_id, date, count)
  values (p_user_id, p_date, p_cost)
  on conflict (user_id, date) do update
    set count = u.count + excluded.count
    where p_limit is null or u.count + excluded.count <= p_limit
  returning u.count into v_count;

  return v_count; -- NULL when the WHERE blocked the update (over the limit)
end;
$$;

create or replace function public.refund_tokens(
  p_user_id text,
  p_date date,
  p_cost int
)
returns int
language sql
security definer
set search_path = public
as $$
  update public.usage
     set count = greatest(0, count - greatest(p_cost, 0))
   where user_id = p_user_id and date = p_date
  returning count;
$$;

-- Only the server (service role) may call these.
revoke all on function public.rate_limit_hit(text, int, int) from public, anon, authenticated;
revoke all on function public.rate_limits_cleanup() from public, anon, authenticated;
revoke all on function public.spend_tokens(text, date, int, int) from public, anon, authenticated;
revoke all on function public.refund_tokens(text, date, int) from public, anon, authenticated;

commit;
