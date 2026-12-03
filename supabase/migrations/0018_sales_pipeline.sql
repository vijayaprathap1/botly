-- 0018 Sales pipeline (super admin only): prospects found on Google Maps, scored from their
-- own website, pitched by hand, followed up. Moved here from the separate botly-sales app so
-- it sits next to Demos and uses the same super-admin login.
--
-- Additive and safe to run more than once. Nothing a customer or visitor sees changes.
-- Access: super admins only (public.is_admin()), like demo_sites. The server writes with the
-- service role after requireAdmin(); customers (owners) can never read these tables.
--
-- Column names match botly-sales/supabase/migrations/*_sales_pipeline.sql (plus demo_site_id
-- and the sales_ prefix), so rows exported from that app's Excel file import straight in.

do $$ begin
  create type public.prospect_stage as enum (
    'found', 'qualified', 'demo_ready', 'pitched', 'opened', 'replied', 'call', 'trial', 'paid', 'lost'
  );
exception when duplicate_object then null; end $$;

create table if not exists public.sales_prospects (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  place_id        text not null unique,            -- Google Maps place id, used for dedupe/upsert
  name            text not null,
  city            text not null,
  category        text,
  address         text,
  phone           text,
  website         text,
  maps_url        text,
  rating          numeric(2,1),
  review_count    integer,
  score           integer,                          -- set by Qualify (0-100)
  score_reasons   jsonb not null default '{}'::jsonb, -- every finding with its quote + source URL
  stage           public.prospect_stage not null default 'found',
  demo_bot_id     uuid,                             -- the demo's bot (kept even if the demo is deleted)
  demo_site_id    uuid references public.demo_sites (id) on delete set null,
  next_action     text,
  next_action_at  timestamptz,
  constraint sales_prospects_rating_range check (rating is null or (rating >= 0 and rating <= 5)),
  constraint sales_prospects_score_range  check (score  is null or (score  >= 0 and score  <= 100))
);
create index if not exists sales_prospects_city_stage_idx on public.sales_prospects (city, stage);
create index if not exists sales_prospects_next_action_idx on public.sales_prospects (next_action_at) where next_action_at is not null;
create index if not exists sales_prospects_demo_idx on public.sales_prospects (demo_site_id) where demo_site_id is not null;

-- A message to a prospect. sent_at null = draft. Botly never sends these: the super admin
-- sends by hand and then marks it sent.
create table if not exists public.sales_touches (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  prospect_id  uuid not null references public.sales_prospects (id) on delete cascade,
  channel      text not null check (channel in ('email', 'instagram', 'visit', 'call', 'whatsapp', 'other')),
  content      text not null,
  sent_at      timestamptz,
  outcome      text                                 -- no_reply, opened_demo, replied, not_interested
);
create index if not exists sales_touches_prospect_idx on public.sales_touches (prospect_id, created_at desc);
create index if not exists sales_touches_drafts_idx   on public.sales_touches (created_at) where sent_at is null;

-- Background runs (Find on Google Maps via Apify, Qualify website scoring) and their progress.
-- Find keeps the raw Maps results so a run can be re-filtered later without paying again.
create table if not exists public.sales_runs (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  finished_at     timestamptz,
  kind            text not null check (kind in ('find', 'qualify')),
  status          text not null default 'running' check (status in ('running', 'saving', 'done', 'failed', 'cancelled')),
  label           text not null,
  city            text,
  max_places      integer,
  apify_run_id    text,
  apify_dataset_id text,
  places          integer,                          -- places Apify returned (what we pay for)
  cost_usd        numeric(8,3) not null default 0,
  progress_done   integer not null default 0,
  progress_total  integer not null default 0,
  log             text[] not null default '{}',
  result          jsonb,
  raw             jsonb,                            -- raw Maps items (find only), for free re-filtering
  error           text,
  created_by      uuid references auth.users (id) on delete set null
);
create index if not exists sales_runs_created_idx on public.sales_runs (kind, created_at desc);

create or replace function public.sales_set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists sales_prospects_set_updated_at on public.sales_prospects;
create trigger sales_prospects_set_updated_at before update on public.sales_prospects
  for each row execute function public.sales_set_updated_at();

alter table public.sales_prospects enable row level security;
alter table public.sales_touches   enable row level security;
alter table public.sales_runs      enable row level security;
drop policy if exists sales_prospects_admin_all on public.sales_prospects;
create policy sales_prospects_admin_all on public.sales_prospects for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists sales_touches_admin_all on public.sales_touches;
create policy sales_touches_admin_all on public.sales_touches for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists sales_runs_admin_all on public.sales_runs;
create policy sales_runs_admin_all on public.sales_runs for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
