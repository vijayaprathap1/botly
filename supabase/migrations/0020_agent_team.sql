-- 0020 Agent team (super admin only): a shared task board so the agents in 0019 can hand work
-- to each other. An agent's run may end with "handoff" actions; each becomes a queued task for
-- another agent, and the agents workflow picks queued tasks up on its next pass. A chain is
-- capped in depth and the workflow caps runs per day (agents/runtime/cli.ts).
--
-- Additive and safe to run more than once. Run after 0019. Nothing customers see changes.

create table if not exists public.agent_tasks (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  from_agent     text not null,            -- agent key, or 'founder'
  to_agent       text not null check (to_agent ~ '^[a-z][a-z0-9-]{1,40}$'),
  title          text not null check (char_length(title) between 3 and 200),
  brief          text not null default '',
  context        jsonb not null default '{}'::jsonb, -- issue/PR links, source run id
  parent_id      uuid references public.agent_tasks (id) on delete set null,
  root_id        uuid,                      -- first task of the chain (itself for a root)
  depth          integer not null default 0 check (depth between 0 and 10),
  status         text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'blocked', 'cancelled')),
  source_run_id  uuid references public.agent_runs (id) on delete set null, -- run that created it
  run_id         uuid references public.agent_runs (id) on delete set null, -- run that worked on it
  result_summary text,
  error          text
);
create index if not exists agent_tasks_queued_idx on public.agent_tasks (created_at) where status = 'queued';
create index if not exists agent_tasks_root_idx on public.agent_tasks (root_id);
create index if not exists agent_tasks_updated_idx on public.agent_tasks (updated_at desc);

alter table public.agent_runs add column if not exists task_id uuid references public.agent_tasks (id) on delete set null;
alter table public.agent_runs drop constraint if exists agent_runs_trigger_check;
alter table public.agent_runs add constraint agent_runs_trigger_check check (trigger in ('schedule', 'manual', 'task'));

alter table public.agent_tasks enable row level security;
drop policy if exists agent_tasks_admin_all on public.agent_tasks;
create policy agent_tasks_admin_all on public.agent_tasks for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
