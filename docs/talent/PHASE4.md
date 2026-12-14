# FastQue Talent: Phase 4 (trust, field registration, plans and fees, analytics, admin)

## What it adds
- **Verification records** (`talent_verifications`): professionals ask for identity, past work, reference, certificate or
  skill checks; employers ask for contact, address, authority to hire, registration or payment reliability. Each record has
  type, status, verifier, private evidence (one of the person's own files), date, expiry, reason, audit, and can be revoked.
  A badge shows only while a check is verified and in date. A verified mobile number is never shown as identity or skill.
  Nobody verifies themself or a business they belong to.
- **Two-way reviews** (`talent_reviews`): only after a confirmed hire or a finished shift, within 30 days, one per side,
  never during an open shift dispute. Employers rate skills, punctuality, communication, conduct, reliability; professionals
  rate environment, paid on time, job as described, conditions, communication. Double-blind: hidden until both have written,
  or 14 days. One reply each. Averages appear only from 3 reviews. Reviews of employers do not name the professional.
  Reporting sends a review to moderation; hiding needs a reason; the author or the subject can appeal.
- **Appeals** (`talent_appeals`) for reviews, rejected or revoked checks, and restrictions. Upholding undoes the decision.
  Restrictions are decided only by a platform admin; nobody decides their own appeal. There are no hidden scores or blacklists.
- **Field registration** (`talent_field_submissions`): field executives (employee login) register professionals and
  businesses at `/employee/talent`, optionally linked to their own CRM lead. Duplicates are refused with a reason. The person
  is notified, signs in with the same verified mobile number, sees the details and either confirms (professionals then finish
  their own registration with date of birth and consent; businesses go to FastQue review) or declines (details erased).
  Pending entries expire after 14 days. Executives are ranked by placed and verified results, not raw registrations.
- **Plans, fees and invoices** (`talent_config`, `talent_invoices`, `talent_invoice_payments`): off unless
  `TALENT_RECRUITMENT_MONETIZATION_ENABLED=true` and an admin switches fees on. Editable example amounts: 3 free posts a month,
  featured ₹199 for 7 days, placement ₹999, assisted ₹1,999, plan ₹299 a month, ₹99 per completed shift (or a percentage).
  Finance creates drafts for unbilled hires and shifts (never twice), issues, discounts, waives, voids and records offline
  payments; a featured job turns on only when its invoice is paid or waived and shows a "Featured" label. No gateway.
- **Analytics** from real rows: growth, hiring funnel, offer acceptance, median days to hire, shift completion and no-shows,
  employer temp spend; advertised pay by profession and city only from 5 jobs; FastQue fees kept separate from wages.
- **Admin**: the FastQue Talent page now has Overview, Employers, Vacancies, Professionals, Reports, Assisted hiring, Interviews,
  Placements, Shifts and disputes, Verification, Reviews, Appeals, Plans and invoices, Field performance, Analytics, Exports
  and audit. CSV exports (open in Excel; no professional phone, email or date of birth; spreadsheet-formula safe; audited),
  audit trail search, bulk approve/reject of employers and vacancies (up to 50, each audited).
- **Staff roles** (add-ons to an internal admin login): RECRUITMENT_ADMIN, RECRUITER, VERIFICATION_OFFICER, SUPPORT, FINANCE.
- Migration `20261214120000_fastque_talent_phase4`: new tables, one new nullable column on `talent_vacancies`, new values on
  the Talent staff-role enum. No table outside Talent is altered.

## Who may do what
| Action | Who |
|---|---|
| Ask for a check | the professional; an employer member |
| Decide a check, see evidence | PLATFORM_ADMIN, VERIFICATION_OFFICER, RECRUITMENT_ADMIN |
| Moderate reviews, decide review appeals | PLATFORM_ADMIN, SUPPORT |
| Decide verification appeals | PLATFORM_ADMIN, VERIFICATION_OFFICER |
| Decide restriction appeals, change fees, bulk decisions | PLATFORM_ADMIN |
| Invoices (create, issue, discount, waive, void, record payment) | PLATFORM_ADMIN, FINANCE |
| Field registration | FIELD_EXECUTIVE (employee login) |
| Field performance | admins, SALES_ADMIN |
| Analytics, audit | PLATFORM_ADMIN, CO_FOUNDER, PLATFORM_VIEWER; employers see their own |
| Exports | PLATFORM_ADMIN, CO_FOUNDER |

## Results (13 Dec 2026, after merging master 105 commits ahead of the Phase 3 base)
| Check | Result |
|---|---|
| Talent e2e, phases 1-4, real PostgreSQL 18 | 53 of 53 (16 + 14 + 15 + 8) |
| Backend unit | 2752 pass, 9 skipped (master's) |
| Shared | 877 pass |
| Web | 1685 pass; the same 5 `ArrivalAlertOverlay` failures as before Talent |
| Owner, admin, CRM and employee web tests with the Talent flag on | 486 pass |
| Typechecks; `src/talent` lint; Talent web lint | clean |
| Migration chain from an empty database (phases 1-3; phase 4 deployed on top) | pass, no Talent drift |

| Item | Status |
|---|---|
| Verification requests, decisions, expiry, revocation, badges, private evidence | Implemented and verified (e2e); admin desk checked in the browser |
| Two-way double-blind reviews, replies, reporting, moderation | Implemented and verified (e2e); screens not clicked through |
| Appeals (review, verification, restriction) | Implemented and verified (e2e) |
| Field registration with consent and duplicate detection, performance ranking | Implemented and verified (e2e and browser at 375 px: send, notice, consent, pre-filled form) |
| Plans, fees, invoices, offline payments, featured jobs, posting limits | Implemented and verified (e2e); admin desk checked in the browser; employer plans screen not clicked through |
| Analytics, CSV exports, audit search, bulk decisions | Implemented and verified (e2e); analytics and exports desk checked in the browser |
| Excel (.xlsx) files | Not implemented: CSV with a byte-order mark opens in Excel |
| Training partners, AI insights, academy | Not implemented (Phases 5-6) |
| Linking a field registration into CRM activity history | Partly: the lead id is stored; no CRM timeline entry yet |
