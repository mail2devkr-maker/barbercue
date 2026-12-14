# FastQue Talent: Phase 1

Profiles, employers, portfolio, landing page, vacancies, search and applications. Phase 2 has not been started.

## Flags (all off unless exactly `true`)
| Backend | Controls |
|---|---|
| `FASTQUE_TALENT_ENABLED` | every public, professional and employer route (404 when off) |
| `TALENT_JOB_SEARCH_ENABLED` | job search, saving, applying |
| `TALENT_EMPLOYER_HIRING_ENABLED` | registering employers, new vacancies, publish/reopen, finding people |
| `TALENT_PUBLIC_PROFILES_ENABLED` | public profiles and their files |
| `TALENT_INSTANT_HIRING_ENABLED`, `TALENT_AI_MATCHING_ENABLED`, `TALENT_RECRUITMENT_MONETIZATION_ENABLED` | read, but nothing is built behind them yet |

Website: `NEXT_PUBLIC_FASTQUE_TALENT_ENABLED` (build time) shows links and pages. Uploads need private storage
(`PRIVATE_STORAGE_DIR` or the private bucket). Existing applications stay manageable when a sub-flag is off;
admin routes work even with Talent off.

## Data
```mermaid
erDiagram
  users ||--o| talent_professionals : has
  talent_professionals ||--o{ talent_skills : lists
  talent_professionals ||--o{ talent_files : uploads
  talent_professionals ||--o{ talent_work_history : lists
  talent_professionals ||--o{ talent_references : lists
  talent_professionals ||--o{ talent_consents : gives
  talent_professionals ||--o{ talent_applications : makes
  talent_professionals ||--o{ talent_saved_jobs : saves
  talent_professionals ||--o{ talent_employer_blocks : sets
  users ||--o{ talent_employer_members : acts
  talent_employers ||--o{ talent_employer_members : has
  talent_employers ||--o{ talent_vacancies : posts
  salons ||--o| talent_employers : "hires through"
  talent_vacancies ||--o{ talent_applications : receives
```
Also `talent_reports` and the append-only `talent_audit_events`. Migration `20261214090000_fastque_talent_phase1` only
creates types, tables, indexes, one function and one trigger; no existing table is altered.

## Workflows
- Professional: sign in → 4-step registration (18+, consent) → private profile → skills, portfolio, history, references →
  choose visibility → search, save, apply (or withdraw, request interview) → follow status.
- Salon owner: dashboard → Hire Staff (salon details reused, must be ACTIVE) → post → screening → live → candidates → review/shortlist/not selected.
- Other employer: `/talent/employers` → register → PENDING → admin approval → same workspace.
- Admin: `/dashboard/admin/talent` → employers, vacancies, professionals, reports; every decision needs a reason.

Vacancy: DRAFT → ACTIVE or PENDING_REVIEW (screening flag) → PAUSED / CLOSED / EXPIRED (by date) / REJECTED. Adverts that ask for
money, restrict by gender, religion or caste, are sexual, invite minors or ask for identity documents are refused outright.

## Roles
| | Public | Any account | Employer member | PLATFORM_VIEWER / CO_FOUNDER | PLATFORM_ADMIN |
|---|---|---|---|---|---|
| Live jobs, public profiles | read | read | read | read | read |
| Own profile, applications | – | own only | own only | – | – |
| Vacancies, candidates | – | – | own employer only | list for moderation | list for moderation |
| Find professionals | – | – | approved only | – | – |
| Moderation decisions | – | – | – | read | write (TOTP session) |

## Privacy rules (tested)
- Private by default; publishing needs a recorded consent. Phone, email, date of birth, references and certificate files are never public.
- An employer sees a phone number only if the candidate ticked the box on that application.
- Own staff are hidden from their salon and the owner's other salons unless they allow it; applying there needs a second confirmation.
  A PUBLIC profile can be seen by anyone, including the current salon, and the page says so.
- Blocking an employer removes the person, their applications and files from that employer.
- Access follows the salon's current owner. Images are re-encoded (EXIF and GPS removed). Export and erase are self-service.
- Videos and PDF certificates are type-checked and size-limited, but not re-encoded.

## API
Base `/api/v1/talent`: `public/*` (landing, jobs, professionals, files, flags), `me*` and `jobs/:id/apply`, `reports`,
`employers*` (register, salon/:id, vacancies, applications, professionals), `admin/*`. Schemas: `packages/shared/src/talent.ts`.

## Assumptions
- Talent stays separate from FastQue Work (see PHASE0.md).
- A live FastQue salon may post at once; that is not a "verified" badge, which needs a completed salon verification.
- Public profiles can be shared by link but carry `noindex`. The résumé is a print page ("Save as PDF") so Hindi renders correctly.
- Notifications use the existing in-app and push channels. No email, SMS or WhatsApp is sent.

## Shared files changed
`schema.prisma` (3 relation lines and new models), `app.module.ts`, `notifications.service.ts`, shared `types`, `i18n`, `index`; web
`dashboard-flags`, `admin-route-access`, `admin-nav`, `owner-nav`, `SiteHeader`. New web entries appear only with the site flag.

## Try it locally
1. Backend: `apps/backend/.env` (git-ignored) points at the `talent_dev` database, port 3100 → `npx nest build && node dist/main.js`.
2. Web: `apps/web/.env.local` → `npx next build && npx next start -p 3101`.
3. Accounts: `node scripts/talent-demo-seed.cjs` in `apps/backend`. Password: `DEMO_PASSWORD` in that file. Admin code: add `--code`.

## Rollback
Set the flags to false. The tables can stay: no existing code reads them. Deploy order: migration, backend, flags, then the website flag.
