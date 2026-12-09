-- CaptionAI — Stripe webhook de-duplication.
-- Paste into Supabase → SQL Editor → Run. Safe to re-run.
--
-- Stripe delivers webhooks at least once, so the same event can arrive twice.
-- The webhook inserts the event id here first; a second delivery hits the
-- primary key and is skipped.

create table if not exists public.stripe_webhook_events (
  id text primary key,                -- Stripe event id (evt_...)
  type text not null,
  livemode boolean not null default false,
  received_at timestamptz not null default now()
);

alter table public.stripe_webhook_events enable row level security;

create index if not exists stripe_webhook_events_received_at_idx
  on public.stripe_webhook_events (received_at);
