-- 0021 Live progress of agent runs (super admin only). While an agent works in GitHub Actions,
-- a small reporter posts short lines ("Reading lib/agents.ts", "Writing the report") to
-- /api/agents/progress with a token that is valid for that one run only; the Board shows them.
--
-- Additive and safe to run more than once. Run after 0020.

create table if not exists public.agent_run_events (
  id         bigint generated always as identity primary key,
  run_id     uuid not null references public.agent_runs (id) on delete cascade,
  at         timestamptz not null default now(),
  kind       text not null check (kind in ('tool', 'text', 'status')),
  text       text not null check (char_length(text) <= 400)
);
create index if not exists agent_run_events_run_idx on public.agent_run_events (run_id, id);

alter table public.agent_run_events enable row level security;
drop policy if exists agent_run_events_admin_all on public.agent_run_events;
create policy agent_run_events_admin_all on public.agent_run_events for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
