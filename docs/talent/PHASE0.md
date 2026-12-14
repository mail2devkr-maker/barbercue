# FastQue Talent: Phase 0 findings and design decisions

Baseline commit: `c55c7ee6ebd413f84c7ea6cad990e2af6db4f04f` (upstream master; rebased from 0d4a5e81 before any code).

## Environment
- Worktree `C:\Users\anjal\barbercue-talent`, branch `feature/fastque-talent`; `npm ci`, shared build and Prisma generate done.
- Docker container `fastque-db` (Postgres 18, 127.0.0.1:5432). Empty databases created for this work: `talent_ci`, `talent_base`.
  All other databases there belong to other sessions: do not migrate or reset them. A crm-fixes backend is connected.
- Empty databases need `scripts/verify-migration-chain.sh` (staged migrations); psql is only available via `docker exec`.
- Existing e2e suites skip unless DATABASE_URL names their own disposable database.

## Reuse / keep separate
- Separate `talent_*` tables and module. FastQue Work is prefunded task gigs with a ledger; Talent is recruitment and
  offline-paid shifts. Sharing tables would change Work's state machines and money rules.
- Reuse: auth, RolesGuard, ZodValidationPipe, IdempotencyInterceptor, DbDeadlineScheduler, PrivateObjectStorageService,
  magic-byte image detection, NotificationDeliveryService (dedupe/retry), Whisper transcriber, Work's guard/audit/access patterns.
- The salon marketplace, inventory upload and onboarding are already on master at the baseline commit.

## Planned decisions (not implemented)
- Internal roles in a `talent_staff_roles` table layered on existing admin roles, not new `Role` enum values.
- Field-assisted registration stores a pending submission by phone; the professional confirms on signing in. No user is created for them.
- Employer membership table; salon owners are authorised by `Salon.ownerUserId`; approved from an ACTIVE salon.
- Shift requirement and per-professional booking are separate; a trigger taking a per-professional advisory lock
  rejects overlapping active bookings (no btree_gist extension needed).
- Flag guards cover creation; admin routes and resolution of existing engagements/payments/disputes stay reachable.
- Append-only audit table; all monetisation in config rows, off by default.
- Notification types need labels in EN and HI and a category in `notifications.service.ts` (exhaustive records).
- `/dashboard/admin/talent` must be added to `admin-route-access.ts`; the admin nav gets one small entry.
- Email: the existing sender covers auth mail only, so Talent email needs separate work.
