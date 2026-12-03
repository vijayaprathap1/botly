# Sales agent (super admin only)

Botly's own sales pipeline: find dental clinics, score them, build a Botly demo, draft pitches
the founder sends by hand, follow up. It is an internal tool. Customers (owners) never see it.

- Dashboard: `/app/admin/agents/sales` (Super admin → Agents → Sales agent). Every page and
  action calls `requireAdmin()`; `app/app/admin/agents/layout.tsx` guards the whole area too.
- Code: logic in `lib/sales/*`, pages in `app/app/admin/agents/sales/*`, Find polling in
  `app/api/admin/agents/sales/runs/[id]/sync`, CLI in `agents/sales/cli.ts`.
- Data: Supabase tables `sales_prospects`, `sales_touches`, `sales_runs` (migration 0018,
  RLS: `is_admin()` only). The CLI uses the service role from `.env.local`.
- Slash commands (from the repo root): `/sales-find <city>`, `/sales-qualify`, `/sales-status`.

## Ideal customer (current niche)
- Dental clinics in one Indian city at a time; Google rating >= 4.3 and >= 100 reviews.
- Has its own website (not only Practo/Justdial/Facebook/Instagram or a short link).
- Bonus signals (Qualify): implants, aligners, smile design, multiple branches, open evenings,
  Tamil/Hindi content, no existing chat widget.

## Hard rules
1. **Never send any message.** No email, WhatsApp, SMS, DM or form submission. Drafts only
   (`sales_touches.sent_at` empty). The founder sends by hand and presses "I sent it".
2. Never message anyone on WhatsApp who hasn't opted in or replied first (enforced by `whatsappAllowed`).
3. Never invent facts about a clinic. Every personalised line comes from their website, Google
   listing or reviews, with the source saved in `score_reasons`.
4. Appointment booking has shipped (migration 0016) and may be pitched. Lead with "never miss
   an after-hours enquiry, in Tamil or English" + callback requests; booking is the extra.
5. Do not scrape reviewer personal data. Do not buy or use lead-enrichment add-ons.
6. Spend guard: Apify Google Maps costs about $0.004 per place; $5 free credit a month.
   Never more than 200 places per run; above 150 ask the founder first (`--yes` only after a yes).
7. Never commit `.env*` files. Never apply migrations to the hosted database yourself.

## Stages
found → qualified → demo_ready → pitched → opened → replied → call → trial → paid | lost
(forward only; `advanceStage` in `lib/sales/stages.ts`).
