# Implementation report, 27 Dec 2026

Built and switched off. Local branch `claude/ai-sales-agent`, not committed, pushed or deployed. It contains the
AI Concierge branch, which has to go first.

**Readiness:** ready for practice (simulation). Not ready for real owners: no channel and no AI model has been live-tested.

## Built

Lead pickup, duplicates, permission proof, WhatsApp conversation in three languages, 77 objections, 117 practice situations,
score with quotes, ten-condition visit gate, manager decision with reason, CRM handover with briefing, employee page,
follow-ups, campaigns and templates, personal joining link, versioned playbook with test, approval and release, 26 switches,
three modes, stop button, limits and automatic pause, results and suggestions, history, retention and deletion.

## Not built or not proven

- WhatsApp, email, SMS, Exotel calls, Instagram, any real AI model: code only, never tried with real accounts.
- Voice worker (Pipecat): not built, only its signed server route. No screen starts a call or an SMS.
- Instagram: incoming messages are not connected. Generated voice notes: none, only approved audio files.
- Practice conversations are written by us. Real owners write in ways the rules do not know; trying it by hand found two such
  mistakes ("Mehnga to nahi hai?", an address read as English), now fixed and tested. Expect more in the first weeks.

- The first WhatsApp test with FastQue's own phones was put off to the deployment phase (27 Dec 2026). It is prepared and locked to
  listed phones: WHATSAPP-TEST.md.

## Reused

Lead Intelligence, CRM leads and meetings, employee sign-in and portal, salon registration, contact suppression list, Concierge
WhatsApp adapter, private speech-to-text, deadline scheduler, roles, admin shell. Open source: see ARCHITECTURE.md; no package added.

## Files and database

New: `apps/backend/src/sales-agent/`, `packages/shared/src/sales-agent.ts`, `apps/web/components/admin/sales-agent/`, employee and
joining pages, tests, CI workflow, these documents. Existing files changed: 16, all small except the schema and the environment template.
Database: one migration, 12 new `sa_*` tables, no existing table changed. Rollback and applying it again were tried on a copy.

## Tests

| Check | Result |
| --- | --- |
| Sales logic and practice conversations | 100 of 100 |
| Sales end to end (own database, WhatsApp stand-in) | 32 of 32 |
| Lead Intelligence; Concierge and field tracking; CRM and onboarding; CRM analytics | 18; 100; 30; 3, all passed |
| Shared package | 993 of 993 |
| Website | 1,931 of 1,936. The 5 failures are in `ArrivalAlertOverlay.test.jsx` (`getVoices is not a function`), code this branch does not touch |
| Website build, type checks, lint of the new code | passed |
| Screens | main admin tabs, employee page, joining page; phone and desktop, light and dark |

Load was tested only with 80 webhooks at once, not with production volume. No outside security review was done.

## Security

No known open problem. Found and corrected while building: personal research fields are left out of lead lists, a talk stays silent
after goodbye, and switching off autonomous campaigns returns to approval. What still needs a person: SECURITY.md.

## Needed from FastQue

Own WhatsApp number and verified Meta business, Meta's current price, approved templates, legal check of permission wording, reading
and approving the playbook. Later: DND and DLT registration, Exotel, an AI model key. Costs, start and rollback: DEPLOY.md.
