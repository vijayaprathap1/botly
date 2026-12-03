---
description: Sales agent - score unscored clinics from their own website (rule-based, sources saved)
argument-hint: [--ids id1,id2]
allowed-tools: Bash(npm run agent:sales -- qualify:*)
---

Follow agents/sales/CLAUDE.md. Never send any message.

1. Run `npm run agent:sales -- qualify --all-unscored` (or `--ids …` if I gave ids: $ARGUMENTS).
   It scores up to 30 clinics per run.
2. Show a table: `Clinic | Score | Stage | Website (domain)`, best first, and how many moved
   to Qualified (score ≥ 50).
3. Say if more are left to score, and suggest building demos and drafting pitches in
   Super admin → Agents → Sales agent.
