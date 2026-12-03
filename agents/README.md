# Agent org (super admin only)

Botly's internal AI team: 16 roles in 4 departments. Dashboard: Super admin → **Agents**
(`/app/admin/agents`); every page and action calls `requireAdmin()` and the tables are
`is_admin()`-only. Customers never see any of it.

| Runtime | Agents | Where it runs |
|---|---|---|
| Scheduled | CEO, CTO, BizDev, PM, System/Solution Architect, UI/UX, QA & Security, DevOps, Customer Success, Trial Closer, Content | GitHub Actions (`.github/workflows/agents.yml`) on your Claude Code subscription |
| Sales | Lead Hunter, Demo Builder, Pitch Writer | The Sales agent (`agents/sales`) |
| Local | Full-Stack Dev | Claude Code on your machine (it edits code) |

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

## One-time setup
1. Run `supabase/migrations/0019_agents.sql` in the Supabase SQL editor.
2. On your PC: `claude setup-token` → copy the token.
3. GitHub → repo → Settings → Secrets and variables → Actions:
   - Secrets: `CLAUDE_CODE_OAUTH_TOKEN`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
   - Variables: `NEXT_PUBLIC_APP_URL` = `https://botly.in`, optionally `USD_INR`
4. Merge `.github/workflows/agents.yml` to `main` (scheduled workflows run from the default branch).
5. For "Run now" and issues: create a fine-grained token (this repo only; Actions + Issues
   read/write) and set `GITHUB_AGENTS_TOKEN`, `GITHUB_AGENTS_REPO` in Vercel.
6. Super admin → Agents → open an agent → tick "Runs on its schedule". All start **off**.

## Limits
- Runs share your Claude Code Pro usage limit with your own Claude Code use. Runs go one at
  a time; keep few agents on daily. A run that hits the limit or max turns is marked failed.
- Master switch on the Agents page stops everything, including Run now.
- Change an agent's behaviour by editing its `.claude/agents/<key>.md`.
