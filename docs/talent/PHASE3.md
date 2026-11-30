# FastQue Talent: Phase 3 (instant hiring, attendance, payment records, disputes)

## What it adds
- Professional tab "Instant work": on/off, "available now" for 2/4/8 hours, weekly days and hours, travel distance, cities,
  optional area rounded to about 1 km, emergency opt-out, alerts per day, quiet hours, days away, open shifts, bookings, earnings.
- Owner tab "Instant hiring": post a shift (hour, half/full day, weekend, festival, wedding, emergency, seasonal, several days),
  people nearby, live shifts, bookings grouped as waiting, upcoming, active, payment, disputes, completed, cancelled.
- `/talent/attend`: the professional enters or scans the employer's one-time code. `/talent/instant-hiring` explains both sides.
- Admin "Shifts and disputes": urgent unfilled shifts, all bookings by status, dispute decisions.
- Migration `20261202110000_fastque_talent_phase3`: new tables, one function and one trigger. No existing table is altered.

## Booking states
APPLIED → SELECTED (employer) → ACCEPTED (professional) → ARRIVAL_PENDING (1 h before) → CHECKED_IN (code) →
STARTED (employer confirms) → COMPLETED (check-out code + employer confirms hours) → PAYMENT_PENDING → CLOSED (professional confirms
every rupee). An "first eligible person" shift goes straight to ACCEPTED because taking it is the explicit acceptance.
Side exits: DECLINED, WITHDRAWN, EXPIRED (acceptance time passed), CANCELLED_BY_EMPLOYER / _PROFESSIONAL (until check-in),
NO_SHOW_PROFESSIONAL / _EMPLOYER (30 minutes after start), DISPUTED → DISPUTE_RESOLVED or back to PAYMENT_PENDING.

## Rules enforced on the server and tested (15 e2e tests)
- A database trigger with a per-person advisory lock refuses two accepted shifts that overlap, whatever the application does.
  Places on a shift are counted under a row lock, so concurrent takers never overfill it.
- Shifts last 1 to 12 hours; over 5 hours needs a 30-minute break; overtime pays at least the normal rate; advert screening applies.
- Attendance codes: 50-bit random, stored only as a hash, one use, 10 minutes, only for that booking's professional, rate limited.
  Location is optional, read once, and kept only as a distance in metres. No continuous tracking.
- Pay is computed from the frozen terms: minutes worked up to the agreed shift, overtime only for extensions both sides agreed.
  Times can be corrected only when the other side agrees.
- Payments are records of money paid directly (cash, UPI, bank). FastQue holds and moves nothing. A payment counts only when the
  professional confirms it; earnings show confirmed money only. Workers never owe a cancellation fee; a late employer cancellation
  or an employer no-show creates the disclosed amount as payable.
- A dispute freezes the payment; a platform admin decides it with a written reason and cannot reduce money already received.
- With instant hiring switched off, nothing new can be posted or taken, while agreed shifts, payments and disputes carry on.
  With Talent off, admins can still decide disputes. Deleting a profile mid-shift or with money owed is refused until resolved.

## Overlap with Connect Recruitment
Master now also has Connect Recruitment (`CONNECT_RECRUITMENT_ENABLED`, `connect_*` tables, `/jobs`, `/account/recruitment`),
built in another session at the same time. It covers jobs, professional profiles, shift offers, interviews, agreements and
payment confirmation over chat. Both are off by default and share no tables. Which one FastQue keeps, or how they merge,
is a product decision that has not been made.

## Results (30 Nov 2026, after merging master 56c5b1d1)
| Check | Result |
|---|---|
| Talent e2e (phases 1-3) on PostgreSQL 18 | 45 of 45 |
| Backend unit | 2389 pass, 9 skipped (master's) |
| Shared | 849 pass |
| Web | 1604 pass; the same 5 `ArrivalAlertOverlay` failures as before Talent |
| Owner/admin web tests with the Talent flag on | 458 pass |
| Typechecks; `src/talent` and Talent web lint | clean |
| Migration chain from an empty database | pass, no Talent drift |

| Item | Status |
|---|---|
| Availability, posting, instant take, QR check-in link at 375 px | Implemented and verified (e2e and browser) |
| Select/accept, expiry, cancellation terms, no-shows, replacement, overlap trigger, payments, corrections, extensions, disputes, reminders | Implemented and verified by e2e; not all clicked through |
| Check-out, hours and payment screens | Implemented; verified by e2e only (a real shift lasts hours) |
| Push to a real device; SMS/WhatsApp | Requires external configuration / not implemented |
| Calendar view of shifts | Not implemented (a list of upcoming dates only) |
