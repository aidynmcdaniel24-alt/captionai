-- CaptionAI — security lock-down (RLS audit, Dec 2026).
-- Paste into Supabase → SQL Editor → Run. Safe to re-run.
--
-- Findings:
--   * Every public table must have row-level security ON. The app talks to
--     Supabase only from the server with the service-role key (which bypasses
--     RLS), so RLS with NO policies = nobody else can read or write.
--   * SECURITY DEFINER functions were executable by the public "anon" role.
--     They bypass RLS, so anyone with the project URL + anon key could e.g.
--     credit affiliate commission (record_affiliate_first_conversion) or
--     inflate affiliate / A/B / testimonial counters.
-- Fix: RLS on everywhere, and only the server (service_role) may call functions.

begin;

-- 1) RLS on for every table in public (no policies → server-only access).
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- 2) No public / anon / authenticated EXECUTE on any function in public.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- 3) Functions created later by this role start locked down too.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema public grant execute on functions to service_role;

commit;

-- Verify: every row should say "RLS on" / "server only".
select 'table' as kind, c.relname as name,
       case when c.relrowsecurity then 'RLS on' else 'RLS OFF' end as status
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
union all
select 'function', p.proname,
       case when has_function_privilege('anon', p.oid, 'EXECUTE') then 'ANON CAN CALL' else 'server only' end
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
order by 3, 1, 2;
