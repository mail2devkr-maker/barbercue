# FastQue Talent: Phase 2 (hiring pipeline and assisted recruitment)

## What it adds
- Owner and employer tabs: Hiring board, Interviews, Offers, Hires, Assisted hiring; invitations from Find professionals.
- Candidate tab "Interviews and offers"; admin tabs Assisted hiring, Interviews, Placements; recruiter roles.
- Migration `20261225001000_fastque_talent_phase2`: new tables only. No existing table is altered.
- One word added to a shared type (`talent` in the deadline scheduler), five notification types with EN/HI labels,
  and `/dashboard/admin/talent` opened to HR and sales admins (the server still decides what they see).

## Workflow
```mermaid
stateDiagram-v2
  APPLIED --> UNDER_REVIEW
  UNDER_REVIEW --> SHORTLISTED
  SHORTLISTED --> INTERVIEW_SCHEDULED: employer schedules
  INTERVIEW_SCHEDULED --> INTERVIEW_COMPLETED: after the start time
  INTERVIEW_SCHEDULED --> NO_SHOW: 15+ minutes late, candidate has not said they attended
  NO_SHOW --> UNDER_REVIEW: candidate contests
  INTERVIEW_COMPLETED --> SKILL_ASSESSMENT
  SHORTLISTED --> OFFER_MADE
  INTERVIEW_COMPLETED --> OFFER_MADE
  SKILL_ASSESSMENT --> OFFER_MADE
  OFFER_MADE --> OFFER_ACCEPTED: candidate only
  OFFER_MADE --> OFFER_DECLINED: candidate only
  OFFER_MADE --> SHORTLISTED: withdrawn or expired
  OFFER_ACCEPTED --> JOINED: candidate states the start date
  JOINED --> PLACEMENT_CONFIRMED: both state the same date
  OFFER_ACCEPTED --> JOINING_CANCELLED: either side, with a reason
```
REJECTED, WITHDRAWN and POSITION_CLOSED also cancel pending interviews, assessments and offers.

## Rules enforced on the server (and tested)
- An employer alone can never reach OFFER_ACCEPTED, JOINED or PLACEMENT_CONFIRMED. Database checks back this up.
- One scheduled interview and one live offer per application; acceptances lock the job, so it cannot exceed its openings.
- An offer cannot be below the advertised minimum for the same pay period.
- Notes, results, scores and recruiter notes never reach the candidate; results and notes stay with that employer.
- Hiring never adds anyone to the salon roster (separate, later, authorised step).
- Reminders three hours before an interview are claimed first, so they are sent once; lapsed offers expire automatically.
- Running hires can finish with posting switched off. Admins can cancel a stuck joining with Talent off.
- Erasing a profile cancels what is pending and deletes free-text notes about the person.

## Assisted recruitment
Request → accepted → sourcing/screening → interviewing → offer → joining → fulfilled (only when confirmed placements reach the
number asked for) → replacement. Replacement 0/7/15/30/45 days, free/discounted/chargeable, fixed once someone is placed.
A fee cannot be recorded unless `TALENT_RECRUITMENT_MONETIZATION_ENABLED` is on. Recruiters see only discoverable people and only
their assigned requests; people must accept an invitation before the employer sees them.

| | Employer member | Candidate | RECRUITER | RECRUITMENT_ADMIN | PLATFORM_ADMIN | VIEWER / CO_FOUNDER |
|---|---|---|---|---|---|---|
| Board, notes, results | own employer | – | – | – | – | – |
| Confirm attendance, offer, start | – | own | – | – | – | – |
| Assisted requests | create, cancel own | – | assigned | all, terms, recruiter | all | – |
| Interviews and placements lists | own | own | – | – | read | read |
| Cancel a stuck joining, grant recruiter roles | – | – | – | – | yes | – |

API: `talent/me/hiring/*`, `talent/employers/:id/{board,hiring,applications/:aid/*,interviews/*,offers/*,invitations,managed,placements/*}`,
`talent/admin/hiring/*`. Schemas: `packages/shared/src/talent-hiring.ts`.

## Not in this phase
Adding a hire to salon staff, editing an agreed joining date, recruiters on field logins, recruiter members for employers,
calendar view, email/SMS/WhatsApp. Phase 3 (instant hiring) has not started.

## Results (25 Nov 2026, base c55c7ee6)
Backend unit 2300 pass; shared 719 pass; web 1532 pass with the same 5 `ArrivalAlertOverlay` failures as before Talent; owner/admin web
tests with the flag on 448 pass; Talent e2e 30 of 30 (16 phase 1, 14 phase 2); fresh migration chain passes with no Talent drift;
typechecks clean; `src/talent` lint clean; web lint unchanged at 55 existing problems. The other existing e2e suites were not re-run for Phase 2.

| Item | Status |
|---|---|
| Board, detail panel, private notes, schedule/cancel interview, offer, accept, start dates, placement | Implemented and verified (e2e and browser, desktop and 375 px) |
| Assisted request, accept, terms, fee refusal, recruiter grant | Implemented and verified (e2e and browser) |
| Reschedule, replies, attendance, no-show contest, assessments, invitations, replacement, reminders, expiry | Implemented and verified by e2e; not clicked through |
| Compare table | Implemented but not verified |
| Admin desk on mobile, Hindi on admin screens | Not verified / English only |
| Push to a real device | Requires external configuration |
