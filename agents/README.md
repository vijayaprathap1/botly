# Agent org (super admin only)

Botly's internal AI team: 16 roles in 4 departments. Dashboard: Super admin → **Agents**
(`/app/admin/agents`); every page and action calls `requireAdmin()` and the tables are
`is_admin()`-only. Customers never see any of it.

| Runtime | Agents | Where it runs |
|---|---|---|
| Scheduled | CEO, CTO, BizDev, PM, System/Solution Architect, UI/UX, QA & Security, DevOps, Customer Success, Trial Closer, Content | GitHub Actions (`.github/workflows/agents.yml`) on your Claude Code subscription |
| Sales | Lead Hunter, Demo Builder, Pitch Writer | The Sales agent (`agents/sales`) |
| Build | Full-Stack Dev | GitHub Actions, only for approved work: opens a pull request, never merges |

## How a run works
1. 07:00 IST daily the workflow asks Botly which agents are due (switched on + cadence).
2. `npm run agent -- prepare <key>` (service role) writes a redacted snapshot to
   `agent-input/` and opens an `agent_runs` row.
3. Claude Code runs the agent's prompt (`.claude/agents/<key>.md`) with **no database key,
   no shell, no code edits** and a turn limit. It writes `agent-output/result.json`.
4. `npm run agent -- report <key>` validates the result (`lib/agent-ops/output.ts`), checks
   every id against the database and queues proposed actions in **Approvals**.
5. You approve: a knowledge answer goes into that customer's assistant, an issue opens on
   GitHub, a message draft is marked ready for you to send by hand. Botly never sends.

## How the team works together
- **Task board** (`agent_tasks`, migration 0020). A run may end with `handoff` actions; each
  becomes a queued task for a teammate, carrying the brief and the sender's report. Allowed
  paths are in `HANDOFFS` (`lib/agents.ts`), e.g. CEO → Product Manager → System Architect /
  UI/UX; Customer Success → PM; DevOps → System Architect; QA → Full-Stack Dev (fixes only).
- **Passes.** Each workflow run is a pass: due agents, then queued tasks. When a pass leaves
  new tasks, its last job starts the next pass at once, so a chain finishes the same morning.
- **Building.** Approving a GitHub issue with "build it" (or giving Full-Stack Dev a task)
  queues a build. A read-only job lets the agent edit and test; a separate job with no AI
  refuses changes to `.github/`/`.env`, pushes an `agent/*` branch and opens a PR into
  `dev`. QA then reviews the PR and may send it back once for fixes. **You merge.**
- **Brakes.** At most `AGENTS_DAILY_LIMIT` runs per IST day (default 8), chains at most 4
  steps, each handoff pair once per chain, 3 handoffs per run, handoffs only to agents that are
  switched on. Runs stuck over 2 hours are marked failed.
- **Watching.** Super admin → Agents → **Board**: a live feed of each running agent (every file
  it reads, search and write, within 2 seconds: `agents/runtime/progress.ts` posts them to
  `/api/agents/progress` with a token valid for that one run, migration 0021), the GitHub steps, queued/working/done/failed columns, chains, and "Give a task". A digest of the
  last 24 hours is emailed to `ALERT_EMAIL` / the first `ADMIN_EMAILS` at 09:00 IST.

## One-time setup
1. Run `supabase/migrations/0019_agents.sql`, `0020_agent_team.sql`, then `0021_agent_run_events.sql`, in the Supabase SQL editor.
2. On your PC: `claude setup-token` → copy the token.
3. GitHub → repo → Settings → Secrets and variables → Actions:
   - Secrets: `CLAUDE_CODE_OAUTH_TOKEN`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
   - Variables: `NEXT_PUBLIC_APP_URL` = `https://botly.in`, optionally `USD_INR`
4. Merge `.github/workflows/agents.yml` to `main` (scheduled workflows run from the default branch).
5. For "Run now" and issues: create a fine-grained token (this repo only; Actions + Issues
   read/write) and set `GITHUB_AGENTS_TOKEN`, `GITHUB_AGENTS_REPO` in Vercel.
6. Super admin → Agents → open an agent → tick "Runs on its schedule". All start **off**.
7. For builds: GitHub → Settings → Actions → General → tick "Allow GitHub Actions to create and
   approve pull requests". Recommended: protect `main` (Settings → Branches → require a pull
   request) so nothing reaches production without you.

## Limits
- Runs share your Claude Code Pro usage limit with your own Claude Code use. Runs go one at
  a time; keep few agents on daily. A run that hits the limit or max turns is marked failed.
- Master switch on the Agents page stops everything, including Run now.
- Change an agent's behaviour by editing its `.claude/agents/<key>.md`.
