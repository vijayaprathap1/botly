---
description: Sales agent - find highly rated dental clinics with websites in a city (Google Maps via Apify)
argument-hint: <city> [--max N]
allowed-tools: Bash(npm run agent:sales -- find:*), Bash(npm run agent:sales -- refilter:*)
---

Find dental-clinic prospects for: **$ARGUMENTS**

Follow agents/sales/CLAUDE.md. Never send any message.

1. If no city was given, ask for one and stop.
2. If `--max` is above 150, tell me the estimated cost (places × $0.004) and wait for a yes,
   then add `--yes`. Never go above 200.
3. Run: `npm run agent:sales -- find --city "<city>" [--max N] [--yes]`
   It prints a JSON summary on stdout (progress on stderr).
4. Show me one line (scraped → kept, cost, new/refreshed, free credit left), the rejection
   breakdown (counts > 0 only), and a table of kept clinics sorted by reviews:
   `# | Clinic | ★ | Reviews | Website (domain only)`
5. End with: "Run /sales-qualify to score these, or open Super admin → Agents → Sales agent."

If it fails, show the error and the likely fix (APIFY_TOKEN missing, migration 0018 not applied,
Supabase env missing). Never retry a paid run automatically; re-filter instead:
`npm run agent:sales -- refilter --run <runId>`.
