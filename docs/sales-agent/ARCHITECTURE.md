# Architecture

```mermaid
flowchart LR
  LI[Lead Intelligence] -->|qualified prospects| L[Leads: duplicates, CRM, stop list, permission]
  L -->|no permission| Q[Needs permission first]
  L -->|permission| C[Campaign] --> G{Send gate}
  M[Meta webhook] --> J[(Job queue)] --> U[Understand] --> S[Conversation state machine] --> G
  G --> WA[WhatsApp adapter]
  S --> P[Proof with quotes] --> V{Ten conditions}
  V -->|all hold| H[Handover] --> CRM[CRM lead + meeting] --> E[Employee portal]
  S --> R[Personal joining link] --> O[Existing registration] --> A[First booking = active]
```

Code: `apps/backend/src/sales-agent/` (services `sa-*.service.ts`, pure logic in `engine/`), shared words and rules in
`packages/shared/src/sales-agent.ts`, screens in `apps/web/components/admin/sales-agent/` and
`apps/web/components/crm/SalesVisits.tsx`.

## Rules that shape it

- **The rules decide, the model only helps to understand.** Prices come from the plan table, offers from the released
  playbook. A model may read a sentence the rules do not know, but must quote the owner's words; it may reword an
  approved answer, and the result is dropped if a number, promise or link changed. It has no tools and no database.
- **One door out.** `SaOutboxService.check` runs at the moment of sending: stop button, switch, mode, stop list,
  permission or open 24-hour window, approved marketing template, hours, city, limits, budget, campaign.
- **Proof, not impressions.** Each score part needs a quote from the owner or a named person's note. "ok" and "thanks"
  prove nothing. The score is not an input of the visit gate.
- **No second truth.** Leads link to `li_prospects`, `EmployeeCrmLead`, `CrmMeeting` and `Salon`; stop requests go to the
  platform-wide `ContactSuppression`, which every other FastQue campaign already obeys.

## Conversation

15 stages (introduction, owner check, discovery, value, objection, interest, meeting, confirmation, ...) that may be
skipped or repeated. Memory holds what was said, asked, promised and left open. One question per message.

## Data (12 tables, `sa_*`, migration `20270105000000_ai_sales_agent`)

`sa_config` settings, mode, stop · `sa_leads` lead, memory, brief · `sa_consents` permission with wording ·
`sa_campaigns` · `sa_templates` · `sa_messages` · `sa_evidence` proof · `sa_objections` · `sa_playbooks` versions ·
`sa_jobs` queue · `sa_usage` cost · `sa_events` history. No existing table is changed.

Jobs: a unique key makes a repeated webhook harmless; rows with one order key run one after another; six tries with
growing pauses, then DEAD (Control centre, "Try again"). An advert whose connection broke is not repeated, because it
may have arrived. A round runs hourly in working hours while a campaign runs, else once a day.

## Open-source decisions (checked 26 Dec 2026)

| Project | Licence | Decision |
| --- | --- | --- |
| langchain-ai/langgraph(js) | MIT | Not used. The state machine is about 500 lines on our own PostgreSQL; a second checkpoint store would add risk without a benefit |
| fbsamples/whatsapp-api-examples | Meta's own, Facebook platforms only | Read as a reference; no code copied |
| pipecat-ai/pipecat | BSD-2-Clause | Chosen for a later voice worker (Python, separate process) |
| exotel/Agent-Stream | MIT | Reference for the audio format only; small project |
| chatwoot/chatwoot | MIT except `enterprise/` | Not used: the CRM and this dashboard already have the inbox and takeover |
| livekit/agents | Apache-2.0 | Not used: Pipecat covers it |

No new package was added.
