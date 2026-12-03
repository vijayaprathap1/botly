-- 0019 Agent org (super admin only): settings, run history and the approval queue for the
-- Claude Code agents in .claude/agents/*.md. The agents run in GitHub Actions
-- (.github/workflows/agents.yml) on the founder's Claude Code subscription; they never get a
-- database key. A separate workflow step (agents/runtime/cli.ts, service role) reads a
-- redacted snapshot for them and saves what they return.
--
-- Additive and safe to run more than once. Nothing a customer or visitor sees changes.
-- Access: super admins only (public.is_admin()), like sales_* and demo_sites.

-- One row per agent, plus key '*' = master switch (enabled=false stops every agent).
create table if not exists public.agent_settings (
  key         text primary key check (key ~ '^(\*|[a-z][a-z0-9-]{1,40})$'),
  enabled     boolean not null default false,
  cadence     text check (cadence is null or cadence in ('daily', 'weekly', 'monthly', 'manual')),
  max_turns   integer check (max_turns is null or (max_turns between 1 and 80)),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users (id) on delete set null
);
insert into public.agent_settings (key, enabled) values ('*', true) on conflict (key) do nothing;

create table if not exists public.agent_runs (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  finished_at     timestamptz,
  agent_key       text not null,
  trigger         text not null default 'schedule' check (trigger in ('schedule', 'manual')),
  status          text not null default 'running' check (status in ('running', 'done', 'failed')),
  summary         text,
  report_markdown text,
  github_run_url  text,
  meta            jsonb not null default '{}'::jsonb,   -- turns, duration, model, cost estimate
  error           text
);
create index if not exists agent_runs_agent_created_idx on public.agent_runs (agent_key, created_at desc);
create index if not exists agent_runs_created_idx on public.agent_runs (created_at desc);

-- Anything that leaves Botly or changes customer/production data waits here for one click.
create table if not exists public.agent_approvals (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  run_id       uuid references public.agent_runs (id) on delete set null,
  agent_key    text not null,
  action_type  text not null check (action_type in ('kb_answer', 'message_draft', 'github_issue', 'note')),
  title        text not null,
  payload      jsonb not null default '{}'::jsonb,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'done', 'failed')),
  result       text,
  decided_by   uuid references auth.users (id) on delete set null,
  decided_at   timestamptz
);
create index if not exists agent_approvals_pending_idx on public.agent_approvals (created_at desc) where status = 'pending';
create index if not exists agent_approvals_run_idx on public.agent_approvals (run_id);

alter table public.agent_settings  enable row level security;
alter table public.agent_runs      enable row level security;
alter table public.agent_approvals enable row level security;
drop policy if exists agent_settings_admin_all on public.agent_settings;
create policy agent_settings_admin_all on public.agent_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists agent_runs_admin_all on public.agent_runs;
create policy agent_runs_admin_all on public.agent_runs for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists agent_approvals_admin_all on public.agent_approvals;
create policy agent_approvals_admin_all on public.agent_approvals for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
