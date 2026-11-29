import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  AUTH_PATHS,
  Role,
  SessionAudience,
  UserStatus,
} from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { OTP_SENDER } from '../src/auth/services/otp-sender';
import { TokenService } from '../src/auth/services/token.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { ConnectConfigService } from '../src/connect/connect-config';
import { ConnectRecruitmentOpsService } from '../src/connect/recruitment/recruitment-ops.service';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * FastQue Connect Recruitment against the real AppModule and a disposable local PostgreSQL
 * (database name must end in _e2e). The spec's flow end to end: an anonymous visitor finds a job,
 * signs up with a real HTTP OTP, opens a conversation, the owner replies and sends a 5-hour shift
 * offer, the professional counters on pay, the owner accepts, the professional confirms; vacancy
 * and overlap are validated, both calendars show it, reminders are generated once, the shift is
 * completed and paid, both sides leave feedback and the owner re-invites. Plus negative cases.
 */
const FLAGS = [
  'FASTQUE_CONNECT_ENABLED',
  'CONNECT_RECRUITMENT_ENABLED',
  'CONNECT_AI_ENABLED',
];
const setFlags = (on: boolean) =>
  FLAGS.forEach((f) => (process.env[f] = on ? 'true' : 'false'));
setFlags(true);
process.env.CONNECT_AI_LLM_ENABLED = 'false';
process.env.CONNECT_AI_LLM_PROVIDER = 'none';
process.env.JWT_ACCESS_SECRET ??= 'recruit-e2e-only-jwt-secret-not-production';
process.env.TOTP_ENCRYPTION_KEY ??=
  'recruit-e2e-only-enc-secret-not-production';
process.env.PRIVATE_STORAGE_DIR ??= `${process.env.TEMP ?? '/tmp'}/recruit-e2e-private`;

let disposable = false;
try {
  const u = new URL(process.env.DATABASE_URL ?? '');
  disposable =
    ['127.0.0.1', 'localhost'].includes(u.hostname) &&
    u.pathname.slice(1).endsWith('_e2e');
} catch {
  disposable = false;
}
const maybe = disposable ? describe : describe.skip;
const TZ = 'Asia/Kolkata';

maybe(
  'FastQue Connect Recruitment (real AppModule, disposable PostgreSQL)',
  () => {
    let app: INestApplication<App>;
    let db: PrismaService;
    let tokens: TokenService;
    let ops: ConnectRecruitmentOpsService;
    const run = randomUUID().slice(0, 6);
    const runDigits = String(parseInt(run, 16) % 10_000_000).padStart(7, '0');
    const t: Record<string, string> = {};
    const uid: Record<string, string> = {};
    const ids: Record<string, string> = {};
    const codes = new Map<string, string>();
    const fakeOtpSender = {
      sendOtp: jest.fn(
        async (to: string, code: string) => void codes.set(to, code),
      ),
    };

    const api = (
      m: 'get' | 'post' | 'put' | 'delete' | 'patch',
      path: string,
      who?: string | null,
      body?: object,
    ) => {
      let r = request(app.getHttpServer())[m](`/api/v1/${path}`);
      if (who) r = r.set('Authorization', `Bearer ${t[who]}`);
      return body === undefined ? r : r.send(body);
    };
    const cm = () => randomUUID().replace(/-/g, '').slice(0, 20);
    const send = (who: string, conv: string, body: string) =>
      api('post', `connect/conversations/${conv}/messages`, who, {
        clientMessageId: cm(),
        body,
      });
    const rc = (conv: string) => `connect/recruitment/conversations/${conv}`;
    const istDate = (daysAhead: number) =>
      new Date(Date.now() + daysAhead * 86_400_000 + 330 * 60_000)
        .toISOString()
        .slice(0, 10);
    const shiftTerms = (
      date: string,
      start: string,
      end: string,
      totalPaise: number,
    ) => ({ kind: 'SHIFT', date, startTime: start, endTime: end, totalPaise });

    async function user(
      label: string,
      roles: Role[],
      audience: SessionAudience,
      phone?: string,
    ) {
      const u = await db.user.create({
        data: {
          email: `recruit-${run}-${label}@example.test`,
          phone: phone ?? null,
          phoneVerifiedAt: phone ? new Date() : null,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      });
      uid[label] = u.id;
      t[label] = tokens.signAccessToken(u.id, roles, audience);
      return u;
    }
    async function salon(label: string, owner: string, cityId: string) {
      const s = await db.salon.create({
        data: {
          ownerUserId: uid[owner],
          name: `Recruit ${label} ${run}`,
          slug: `recruit-${label}-${run}`,
          cityId,
          addressLine: '12 Market Road',
          status: 'ACTIVE',
          timezone: TZ,
          currency: 'INR',
          lat: 28.6,
          lng: 77.2,
        },
      });
      await db.userRole.create({
        data: { userId: uid[owner], role: Role.SALON_OWNER, salonId: s.id },
      });
      ids[label] = s.id;
      return s;
    }
    async function pro(label: string, discoverable = false) {
      await user(
        label,
        [Role.CUSTOMER],
        SessionAudience.CUSTOMER,
        `+9188${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
      );
      const r = await api('put', 'connect/recruitment/me/profile', label, {
        displayName: `Pro ${label}`,
        profession: 'HAIR_STYLIST',
        city: `Recruitville ${run}`,
        experienceYears: 3,
        skills: ['Colour'],
        discoverable,
      });
      expect(r.status).toBe(200);
    }
    async function job(
      salonLabel: string,
      owner: string,
      employmentType = 'SHIFT',
    ) {
      const r = await api(
        'post',
        `connect/recruitment/salons/${ids[salonLabel]}/jobs`,
        owner,
        {
          title: `Stylist ${salonLabel}`,
          profession: 'HAIR_STYLIST',
          employmentType,
          description: 'Weekend help with cuts and colour',
          payMinPaise: 80_000,
          payMaxPaise: 150_000,
          payUnit: 'SHIFT',
          hours: '10 AM – 3 PM',
          vacancies: 2,
        },
      );
      expect(r.status).toBe(201);
      return r.body.id as string;
    }
    async function contact(
      who: string,
      jobId: string,
      intent = 'CONNECT',
      extra: object = {},
    ) {
      const r = await api(
        'post',
        `connect/recruitment/me/jobs/${jobId}/contact`,
        who,
        { intent, ...extra },
      );
      expect(r.status).toBe(200);
      return r.body.conversationId as string;
    }
    async function shift(
      salonLabel: string,
      owner: string,
      terms: object,
      vacancies = 1,
    ) {
      const r = await api(
        'post',
        `connect/recruitment/salons/${ids[salonLabel]}/shifts`,
        owner,
        { title: 'Saturday cover', vacancies, expiresInHours: 48, terms },
      );
      expect(r.status).toBe(201);
      return r.body.id as string;
    }
    async function offer(owner: string, conv: string, shiftId: string) {
      const r = await api('post', `${rc(conv)}/offers`, owner, {
        kind: 'SHIFT',
        shiftId,
      });
      expect(r.status).toBe(201);
      return r.body;
    }

    beforeAll(async () => {
      process.env.NODE_ENV = 'test';
      process.env.OTP_TEST_SENDER_ENABLED = 'true';
      process.env.OTP_HASH_SECRET = randomUUID() + randomUUID();
      process.env.OTP_ALLOWED_COUNTRY_CALLING_CODES = '91';
      process.env.OTP_MAX_DAILY_GLOBAL_SENDS = '1000';
      process.env.OTP_MAX_ROLLING_24H_GLOBAL_SENDS = '1000';
      process.env.OTP_MAX_DAILY_PER_COUNTRY_SENDS = '1000';
      const mod = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(OTP_SENDER)
        .useValue(fakeOtpSender)
        .compile();
      app = mod.createNestApplication();
      app.setGlobalPrefix('api/v1');
      app.useGlobalFilters(new AllExceptionsFilter());
      await app.init();
      db = app.get(PrismaService);
      tokens = app.get(TokenService);
      ops = app.get(ConnectRecruitmentOpsService);
      const { ThrottlerGuard } = await import('@nestjs/throttler');
      jest
        .spyOn(ThrottlerGuard.prototype, 'canActivate')
        .mockResolvedValue(true);
      await db.connectPlatformConfig.deleteMany({ where: { id: 'global' } });

      const city = await db.city.create({
        data: {
          name: `Recruitville ${run}`,
          slug: `recruitville-${run}`,
          countryCode: 'IN',
          state: 'Delhi',
          country: 'India',
        },
      });
      ids.city = city.id;
      await user('owner', [Role.SALON_OWNER], SessionAudience.STAFF);
      await user('owner2', [Role.SALON_OWNER], SessionAudience.STAFF);
      await salon('salon', 'owner', city.id);
      await salon('salon2', 'owner2', city.id);
      // A receptionist with a Connect grant: must never see recruitment.
      await user('rec', [Role.SALON_STAFF], SessionAudience.STAFF);
      await db.userRole.create({
        data: { userId: uid.rec, role: Role.SALON_STAFF, salonId: ids.salon },
      });
      await db.salonStaff.create({
        data: {
          salonId: ids.salon,
          userId: uid.rec,
          displayName: 'Ravi',
          roleInSalon: 'BARBER',
          status: 'ACTIVE',
        },
      });
      await db.connectStaffGrant.create({
        data: {
          salonId: ids.salon,
          userId: uid.rec,
          role: 'RECEPTIONIST',
          grantedById: uid.owner,
        },
      });
      await user('admin', [Role.PLATFORM_ADMIN], SessionAudience.ADMIN);
      ids.job = await job('salon', 'owner');
    });

    afterAll(async () => {
      setFlags(false);
      await app?.close();
    });

    it('runs the whole flow: anonymous job → OTP → chat → offer, counter, accept, confirm → calendars → reminders → completion, payment, feedback → re-invite', async () => {
      // 1. Anonymous browsing: the job and the salon's public facts, no professional data.
      const list = await api('get', 'connect/recruitment/jobs');
      expect(list.status).toBe(200);
      const listed = list.body.jobs.find(
        (j: { id: string }) => j.id === ids.job,
      );
      expect(listed).toMatchObject({
        title: 'Stylist salon',
        salon: { verified: true },
      });
      expect(JSON.stringify(list.body)).not.toMatch(
        /phone|professionalId|customerId/,
      );
      expect(
        (await api('get', `connect/recruitment/jobs/${ids.job}`)).status,
      ).toBe(200);
      // Tapping Connect needs a sign-in.
      expect(
        (
          await api(
            'post',
            `connect/recruitment/me/jobs/${ids.job}/contact`,
            null,
            { intent: 'CONNECT' },
          )
        ).status,
      ).toBe(401);

      // 2. Quick OTP sign-up through the real HTTP endpoints.
      const phone = `+919${runDigits}01`;
      await request(app.getHttpServer())
        .post(`/api/v1/auth/${AUTH_PATHS.otpRequest}`)
        .send({ phone })
        .expect(201);
      const code = codes.get(phone)!;
      const verified = await request(app.getHttpServer())
        .post(`/api/v1/auth/${AUTH_PATHS.otpVerify}`)
        .send({ phone, code });
      expect(verified.status).toBe(201);
      t.pro = verified.body.tokens.accessToken;
      uid.pro = verified.body.user.id;
      // A minimal profile is required before contacting.
      const noProfile = await api(
        'post',
        `connect/recruitment/me/jobs/${ids.job}/contact`,
        'pro',
        { intent: 'CONNECT' },
      );
      expect(noProfile.status).toBe(409);
      expect(noProfile.body.error.code).toBe('RECRUIT_PROFILE_REQUIRED');
      expect(
        (
          await api('put', 'connect/recruitment/me/profile', 'pro', {
            displayName: 'Asha',
            profession: 'HAIR_STYLIST',
            city: 'Recruitville',
          })
        ).status,
      ).toBe(200);

      // 3. Connect with the owner using a suggested starter; the job is attached automatically.
      const conv = await contact('pro', ids.job, 'CONNECT', {
        starterKey: 'still_available',
      });
      ids.conv = conv;
      const msgs = (
        await api('get', `connect/conversations/${conv}/messages`, 'pro')
      ).body;
      const items = msgs.messages ?? msgs;
      expect(
        items.some(
          (m: {
            kind: string;
            meta: { card?: { type: string; id: string } };
          }) =>
            m.kind === 'RECRUITMENT_CARD' &&
            m.meta?.card?.type === 'JOB' &&
            m.meta.card.id === ids.job,
        ),
      ).toBe(true);
      expect(
        items.some(
          (m: { body: string }) => m.body === 'Is this job still available?',
        ),
      ).toBe(true);

      // Unified inbox: the owner sees it under Instant hiring with an unread count.
      const inbox = await api(
        'get',
        `connect/salons/${ids.salon}/inbox?category=INSTANT_HIRING`,
        'owner',
      );
      expect(inbox.status).toBe(200);
      expect(
        inbox.body.conversations.map((c: { id: string }) => c.id),
      ).toContain(conv);
      expect(inbox.body.categories.INSTANT_HIRING.unread).toBeGreaterThan(0);
      expect(
        (
          await api(
            'get',
            `connect/salons/${ids.salon}/inbox?category=CUSTOMERS`,
            'owner',
          )
        ).body.conversations.map((c: { id: string }) => c.id),
      ).not.toContain(conv);
      // The owner replies.
      expect(
        (await send('owner', conv, 'Yes! Are you free on Saturday?')).status,
      ).toBe(201);

      // Header shows only what each side may see: no phone without consent.
      const ctx = await api('get', `${rc(conv)}/context`, 'owner');
      expect(ctx.body).toMatchObject({
        viewerSide: 'SALON',
        professional: { displayName: 'Asha', phone: null, phoneVerified: true },
        activeJob: { id: ids.job },
      });
      expect(
        (await api('get', `${rc(conv)}/context`, 'pro')).body.salon.name,
      ).toContain('Recruit salon');

      // 4. A 5-hour shift offer: 10–3 for ₹1,000.
      const date = istDate(3);
      ids.shift = await shift(
        'salon',
        'owner',
        shiftTerms(date, '10:00', '15:00', 100_000),
      );
      const o1 = await offer('owner', conv, ids.shift);
      expect(o1).toMatchObject({
        status: 'OPEN',
        currentVersion: 1,
        salonAcceptedVersion: 1,
        can: { counter: true, withdraw: true },
      });
      expect(o1.revisions[0].line).toContain('(5 h) · ₹1,000 guaranteed');
      // The professional counters: 11–4 for ₹1,250.
      const c2 = await api(
        'post',
        `${rc(conv)}/offers/${o1.id}/counter`,
        'pro',
        { baseVersion: 1, terms: shiftTerms(date, '11:00', '16:00', 125_000) },
      );
      expect(c2.status).toBe(200);
      expect(c2.body).toMatchObject({
        currentVersion: 2,
        proAcceptedVersion: 2,
        salonAcceptedVersion: null,
      });
      expect(c2.body.revisions[1].changed).toEqual([
        'endTime',
        'startTime',
        'totalPaise',
      ]);
      // A stale accept of version 1 is refused.
      const stale = await api(
        'post',
        `${rc(conv)}/offers/${o1.id}/decision`,
        'owner',
        { action: 'ACCEPT', version: 1 },
      );
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('RECRUIT_STALE_VERSION');
      // The owner accepts version 2 → agreed, waiting for the professional.
      const agreed = await api(
        'post',
        `${rc(conv)}/offers/${o1.id}/decision`,
        'owner',
        { action: 'ACCEPT', version: 2 },
      );
      expect(agreed.body).toMatchObject({
        status: 'AGREED',
        can: { confirm: false },
      });
      expect(
        (await api('get', `${rc(conv)}/offers/${o1.id}`, 'pro')).body.can
          .confirm,
      ).toBe(true);
      // The public job posting was never edited by the negotiation.
      expect(
        (await db.connectJobPost.findUniqueOrThrow({ where: { id: ids.job } }))
          .payMaxPaise,
      ).toBe(150_000);

      // 5. Two confirmations at once (double tap / two devices): exactly one books.
      const [a, b] = await Promise.all([
        api('post', `${rc(conv)}/offers/${o1.id}/decision`, 'pro', {
          action: 'CONFIRM',
          version: 2,
        }),
        api('post', `${rc(conv)}/offers/${o1.id}/decision`, 'pro', {
          action: 'CONFIRM',
          version: 2,
        }),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      const confirmed = a.status === 200 ? a.body : b.body;
      expect(confirmed.status).toBe('CONFIRMED');
      ids.agreement = confirmed.agreementId;
      expect(
        await db.connectAgreement.count({ where: { offerId: o1.id } }),
      ).toBe(1);
      const shiftRow = await db.connectShift.findUniqueOrThrow({
        where: { id: ids.shift },
      });
      expect(shiftRow).toMatchObject({ filledCount: 1, status: 'FILLED' });
      const agreement = await db.connectAgreement.findUniqueOrThrow({
        where: { id: ids.agreement },
      });
      expect(agreement).toMatchObject({ version: 2, totalPaise: 125_000 });
      expect(agreement.startsAt!.toISOString()).toBe(
        new Date(`${date}T11:00:00+05:30`).toISOString(),
      );

      // Both calendars show it; the summary separates confirmed from proposed.
      const salonCal = await api(
        'get',
        `connect/recruitment/salons/${ids.salon}/schedule`,
        'owner',
      );
      expect(
        salonCal.body.agreements.map((x: { id: string }) => x.id),
      ).toContain(ids.agreement);
      const proCal = await api('get', 'connect/recruitment/me/schedule', 'pro');
      expect(proCal.body.agreements.map((x: { id: string }) => x.id)).toContain(
        ids.agreement,
      );
      const summary = await api('get', `${rc(conv)}/summary`, 'pro');
      expect(summary.body.confirmed).toHaveLength(1);
      expect(summary.body.proposed).toHaveLength(0);
      expect(summary.body.source).toBe('RECORDS');

      // 6. Reminders are generated once.
      const before = new Date(agreement.startsAt!.getTime() - 3_600_000);
      expect((await ops.runDue(before)).reminders).toBeGreaterThanOrEqual(1);
      expect((await ops.runDue(before)).reminders).toBe(0);
      expect(
        await db.connectMessage.count({
          where: {
            conversationId: conv,
            meta: { path: ['card', 'systemType'], equals: 'SHIFT_REMINDER' },
          },
        }),
      ).toBe(1);

      // 7. Completion is refused before the start, then allowed after it.
      const early = await api(
        'post',
        `${rc(conv)}/agreements/${ids.agreement}/action`,
        'owner',
        { action: 'COMPLETE' },
      );
      expect(early.status).toBe(409);
      await db.connectAgreement.update({
        where: { id: ids.agreement },
        data: {
          startsAt: new Date(Date.now() - 6 * 3_600_000),
          endsAt: new Date(Date.now() - 3_600_000),
        },
      });
      expect(
        (
          await api(
            'post',
            `${rc(conv)}/agreements/${ids.agreement}/action`,
            'pro',
            { action: 'COMPLETE' },
          )
        ).status,
      ).toBe(409);
      expect(
        (
          await api(
            'post',
            `${rc(conv)}/agreements/${ids.agreement}/action`,
            'owner',
            { action: 'COMPLETE' },
          )
        ).body.status,
      ).toBe('COMPLETED');
      // Confirming payment before the salon marks it paid is refused.
      expect(
        (
          await api(
            'post',
            `${rc(conv)}/agreements/${ids.agreement}/action`,
            'pro',
            { action: 'CONFIRM_PAYMENT' },
          )
        ).status,
      ).toBe(409);
      expect(
        (
          await api(
            'post',
            `${rc(conv)}/agreements/${ids.agreement}/action`,
            'owner',
            { action: 'MARK_PAID' },
          )
        ).body.paymentMarkedAt,
      ).toEqual(expect.any(String));
      expect(
        (
          await api(
            'post',
            `${rc(conv)}/agreements/${ids.agreement}/action`,
            'pro',
            { action: 'CONFIRM_PAYMENT' },
          )
        ).body.paymentConfirmedAt,
      ).toEqual(expect.any(String));

      // 8. Feedback from both sides, once each.
      expect(
        (
          await api(
            'post',
            `${rc(conv)}/agreements/${ids.agreement}/feedback`,
            'owner',
            { rating: 5, comment: 'Great work' },
          )
        ).status,
      ).toBe(200);
      expect(
        (
          await api(
            'post',
            `${rc(conv)}/agreements/${ids.agreement}/feedback`,
            'pro',
            { rating: 4 },
          )
        ).status,
      ).toBe(200);
      expect(
        (
          await api(
            'post',
            `${rc(conv)}/agreements/${ids.agreement}/feedback`,
            'pro',
            { rating: 1 },
          )
        ).status,
      ).toBe(409);

      // 9. The owner re-invites the same professional for another shift.
      const hires = await api(
        'get',
        `connect/recruitment/salons/${ids.salon}/past-hires`,
        'owner',
      );
      expect(
        hires.body.find((h: { userId: string }) => h.userId === uid.pro),
      ).toMatchObject({ completedHere: 1, conversationId: conv });
      const next = await shift(
        'salon',
        'owner',
        shiftTerms(istDate(5), '10:00', '15:00', 110_000),
      );
      expect((await offer('owner', conv, next)).status).toBe('OPEN');

      // Analytics come from the real rows.
      const an = await api(
        'get',
        `connect/recruitment/salons/${ids.salon}/analytics`,
        'owner',
      );
      expect(an.body).toMatchObject({
        offersSent: 2,
        offersAccepted: 1,
        confirmedShifts: 1,
        conversations: 1,
      });
      expect(
        (await api('get', 'connect/recruitment/me/analytics', 'pro')).body,
      ).toMatchObject({ completed: 1, pendingOffers: 1 });
    });

    it('keeps recruitment away from other salons, front-desk staff and booking-only features', async () => {
      const conv = ids.conv;
      await pro('stranger');
      expect((await api('get', `${rc(conv)}/context`, 'owner2')).status).toBe(
        404,
      );
      expect((await api('get', `${rc(conv)}/context`, 'stranger')).status).toBe(
        404,
      );
      expect(
        (await api('get', `connect/conversations/${conv}`, 'rec')).status,
      ).toBe(404);
      const recInbox = await api(
        'get',
        `connect/salons/${ids.salon}/inbox`,
        'rec',
      );
      expect(
        recInbox.body.conversations.map((c: { id: string }) => c.id),
      ).not.toContain(conv);
      expect(
        (
          await api(
            'get',
            `connect/recruitment/salons/${ids.salon}/jobs`,
            'rec',
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await api(
            'get',
            `connect/recruitment/salons/${ids.salon}/discover`,
            'owner2',
          )
        ).status,
      ).toBe(404);
      // The professional's customer history at this salon is never reachable from recruitment.
      expect(
        (await api('get', `connect/conversations/${conv}/history`, 'owner'))
          .status,
      ).toBe(404);
      expect(
        (await api('get', `connect/conversations/${conv}/actions`, 'owner'))
          .status,
      ).toBe(404);
      // Only the salon sends offers.
      expect(
        (
          await api('post', `${rc(conv)}/offers`, 'pro', {
            kind: 'SHIFT',
            shiftId: ids.shift,
          })
        ).status,
      ).toBe(403);
      // Admin overview: aggregates only.
      const ov = await api(
        'get',
        'connect/recruitment/admin/overview',
        'admin',
      );
      expect(ov.status).toBe(200);
      expect(ov.body.recruitmentConversations).toBeGreaterThanOrEqual(1);
      expect(
        (await api('get', 'connect/recruitment/admin/overview', 'owner'))
          .status,
      ).toBe(403);
    });

    it('never overbooks: two professionals race for the last vacancy', async () => {
      await pro('p1');
      await pro('p2');
      const c1 = await contact('p1', ids.job);
      const c2 = await contact('p2', ids.job);
      const s = await shift(
        'salon',
        'owner',
        shiftTerms(istDate(7), '09:00', '13:00', 90_000),
        1,
      );
      const o1 = await offer('owner', c1, s);
      const o2 = await offer('owner', c2, s);
      const [r1, r2] = await Promise.all([
        api('post', `${rc(c1)}/offers/${o1.id}/decision`, 'p1', {
          action: 'ACCEPT',
          version: 1,
        }),
        api('post', `${rc(c2)}/offers/${o2.id}/decision`, 'p2', {
          action: 'ACCEPT',
          version: 1,
        }),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
      const loser = r1.status === 409 ? r1 : r2;
      expect(loser.body.error.code).toBe('RECRUIT_NO_VACANCY');
      expect(
        (await db.connectShift.findUniqueOrThrow({ where: { id: s } }))
          .filledCount,
      ).toBe(1);
      expect(await db.connectAgreement.count({ where: { shiftId: s } })).toBe(
        1,
      );
    });

    it('refuses overlapping shifts across salons, and frees the vacancy on cancellation', async () => {
      await pro('p3');
      const date = istDate(9);
      const c1 = await contact('p3', ids.job);
      const s1 = await shift(
        'salon',
        'owner',
        shiftTerms(date, '10:00', '15:00', 100_000),
        2,
      );
      const o1 = await offer('owner', c1, s1);
      const ok = await api('post', `${rc(c1)}/offers/${o1.id}/decision`, 'p3', {
        action: 'ACCEPT',
        version: 1,
      });
      expect(ok.status).toBe(200);
      // Another salon offers 2–6 PM the same day.
      const job2 = await job('salon2', 'owner2');
      const c2 = await contact('p3', job2);
      const s2 = await shift(
        'salon2',
        'owner2',
        shiftTerms(date, '14:00', '18:00', 80_000),
        1,
      );
      const o2 = await offer('owner2', c2, s2);
      const view = await api('get', `${rc(c2)}/offers/${o2.id}`, 'p3');
      expect(view.body.conflicts).toHaveLength(1);
      // The other salon only learns that a clash exists.
      expect(
        (await api('get', `${rc(c2)}/offers/${o2.id}`, 'owner2')).body
          .conflicts,
      ).toBe(true);
      const clash = await api(
        'post',
        `${rc(c2)}/offers/${o2.id}/decision`,
        'p3',
        { action: 'ACCEPT', version: 1 },
      );
      expect(clash.status).toBe(409);
      expect(clash.body.error.code).toBe('RECRUIT_OVERLAP');
      // Cancelling the first booking (with a reason) frees both the vacancy and the time.
      const agreementId = ok.body.agreementId;
      expect(
        (
          await api(
            'post',
            `${rc(c1)}/agreements/${agreementId}/action`,
            'p3',
            { action: 'CANCEL' },
          )
        ).status,
      ).toBe(400);
      const cancelled = await api(
        'post',
        `${rc(c1)}/agreements/${agreementId}/action`,
        'p3',
        { action: 'CANCEL', reason: 'Family function' },
      );
      expect(cancelled.body.status).toBe('CANCELLED');
      expect(
        (await db.connectShift.findUniqueOrThrow({ where: { id: s1 } }))
          .filledCount,
      ).toBe(0);
      expect(
        (
          await api('post', `${rc(c2)}/offers/${o2.id}/decision`, 'p3', {
            action: 'ACCEPT',
            version: 1,
          })
        ).status,
      ).toBe(200);
    });

    it('expires offers and refuses to accept them', async () => {
      await pro('p4');
      const c = await contact('p4', ids.job);
      const s = await shift(
        'salon',
        'owner',
        shiftTerms(istDate(11), '10:00', '14:00', 70_000),
      );
      const o = await offer('owner', c, s);
      await db.connectOffer.update({
        where: { id: o.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const r = await api('post', `${rc(c)}/offers/${o.id}/decision`, 'p4', {
        action: 'ACCEPT',
        version: 1,
      });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('RECRUIT_OFFER_EXPIRED');
      expect(
        (await db.connectOffer.findUniqueOrThrow({ where: { id: o.id } }))
          .status,
      ).toBe('EXPIRED');
      expect(
        (await db.connectShift.findUniqueOrThrow({ where: { id: s } }))
          .filledCount,
      ).toBe(0);
    });

    it('turns unsolicited outreach into connection requests the professional controls', async () => {
      await pro('open', true);
      await pro('hidden', false);
      const found = await api(
        'get',
        `connect/recruitment/salons/${ids.salon}/discover?profession=HAIR_STYLIST`,
        'owner',
      );
      const card = found.body.professionals.find(
        (p: { userId: string }) => p.userId === uid.open,
      );
      expect(card).toMatchObject({ phone: null, conversationId: null });
      expect(
        found.body.professionals.some(
          (p: { userId: string }) => p.userId === uid.hidden,
        ),
      ).toBe(false);
      expect(
        (
          await api(
            'post',
            `connect/recruitment/salons/${ids.salon}/reach-out`,
            'owner',
            { professionalId: uid.hidden, purpose: 'CONNECT' },
          )
        ).status,
      ).toBe(404);

      const req = await api(
        'post',
        `connect/recruitment/salons/${ids.salon}/reach-out`,
        'owner',
        {
          professionalId: uid.open,
          purpose: 'OFFER_SHIFT',
          message: 'We need weekend help',
        },
      );
      expect(req.body).toMatchObject({ mode: 'REQUEST', conversationId: null });
      // No direct message is possible yet, and a second request is refused.
      expect(
        await db.connectConversation.findUnique({
          where: { recruitmentKey: `${ids.salon}:${uid.open}` },
        }),
      ).toBeNull();
      expect(
        (
          await api(
            'post',
            `connect/recruitment/salons/${ids.salon}/reach-out`,
            'owner',
            { professionalId: uid.open, purpose: 'CONNECT' },
          )
        ).status,
      ).toBe(409);
      const mine = await api('get', 'connect/recruitment/me/requests', 'open');
      expect(mine.body[0]).toMatchObject({
        id: req.body.requestId,
        purpose: 'OFFER_SHIFT',
      });
      // Another user cannot answer it.
      expect(
        (
          await api(
            'post',
            `connect/recruitment/me/requests/${req.body.requestId}/decision`,
            'hidden',
            { decision: 'ACCEPT' },
          )
        ).status,
      ).toBe(404);
      const acc = await api(
        'post',
        `connect/recruitment/me/requests/${req.body.requestId}/decision`,
        'open',
        { decision: 'ACCEPT' },
      );
      expect(acc.body.status).toBe('ACCEPTED');
      expect(
        (await send('owner', acc.body.conversationId, 'Thanks for accepting!'))
          .status,
      ).toBe(201);

      // Declines and blocks.
      const owner2Req = await api(
        'post',
        `connect/recruitment/salons/${ids.salon2}/reach-out`,
        'owner2',
        { professionalId: uid.open, purpose: 'CONNECT' },
      );
      await api(
        'post',
        `connect/recruitment/me/requests/${owner2Req.body.requestId}/decision`,
        'open',
        { decision: 'DECLINE' },
      ).expect(200);
      const again = await api(
        'post',
        `connect/recruitment/salons/${ids.salon2}/reach-out`,
        'owner2',
        { professionalId: uid.open, purpose: 'CONNECT' },
      );
      expect(again.body.error.code).toBe('RECRUIT_RECENTLY_DECLINED');
      await db.connectConnectionRequest.updateMany({
        where: { salonId: ids.salon2, professionalId: uid.open },
        data: { decidedAt: new Date(Date.now() - 40 * 86_400_000) },
      });
      const third = await api(
        'post',
        `connect/recruitment/salons/${ids.salon2}/reach-out`,
        'owner2',
        { professionalId: uid.open, purpose: 'CONNECT' },
      );
      await api(
        'post',
        `connect/recruitment/me/requests/${third.body.requestId}/decision`,
        'open',
        { decision: 'BLOCK' },
      ).expect(200);
      expect(
        (
          await api(
            'post',
            `connect/recruitment/salons/${ids.salon2}/reach-out`,
            'owner2',
            { professionalId: uid.open, purpose: 'CONNECT' },
          )
        ).status,
      ).toBe(403);
      const after = await api(
        'get',
        `connect/recruitment/salons/${ids.salon2}/discover`,
        'owner2',
      );
      expect(
        after.body.professionals.some(
          (p: { userId: string }) => p.userId === uid.open,
        ),
      ).toBe(false);
    });

    it('blocks messages both ways from a conversation, and unblocks', async () => {
      await pro('p5');
      const c = await contact('p5', ids.job);
      await api('post', `${rc(c)}/block`, 'p5', { on: true }).expect(200);
      expect((await send('owner', c, 'Hello?')).status).toBe(403);
      expect((await send('p5', c, 'test')).status).toBe(403);
      await api('post', `${rc(c)}/block`, 'p5', { on: false }).expect(200);
      expect((await send('owner', c, 'Hello again')).status).toBe(201);
    });

    it('flags advance-payment and phishing messages for moderation, and refuses bulk spam', async () => {
      await pro('p6');
      await pro('p7');
      const c6 = await contact('p6', ids.job);
      const c7 = await contact('p7', ids.job);
      const scam = await send(
        'owner',
        c6,
        'Pay ₹500 registration fee first to confirm your joining',
      );
      expect(scam.status).toBe(201);
      expect(scam.body.meta.risk.flags).toContain('ADVANCE_PAYMENT');
      expect(scam.body.meta.risk.warnings[0]).toContain(
        'never asks professionals to pay',
      );
      await new Promise((r) => setTimeout(r, 300));
      const report = await db.connectReport.findFirst({
        where: { conversationId: c6, reporterUserId: 'SYSTEM_RULES' },
      });
      expect(report?.reason).toBe('AUTO_ADVANCE_PAYMENT');
      // Bulk spam: the same long text into many conversations.
      await db.connectPlatformConfig.upsert({
        where: { id: 'global' },
        create: {
          id: 'global',
          config: { recruitment: { bulkSpamThreshold: 1 } },
        },
        update: { config: { recruitment: { bulkSpamThreshold: 1 } } },
      });
      app.get(ConnectConfigService)['cache'] = null;
      const text = `Weekend offer for all stylists ${run}, reply soon`;
      expect((await send('owner', c6, text)).status).toBe(201);
      const spam = await send('owner', c7, text);
      expect(spam.status).toBe(429);
      expect(spam.body.error.code).toBe('CONNECT_BULK_SPAM');
      await db.connectPlatformConfig.deleteMany({ where: { id: 'global' } });
      app.get(ConnectConfigService)['cache'] = null;
    });

    it('schedules interviews in chat: propose, confirm by the other side, reschedule, remind, cancel', async () => {
      await pro('p8');
      const c = await contact('p8', ids.job, 'APPLY', {
        body: 'I have 4 years of experience',
      });
      const video = await api('post', `${rc(c)}/interviews`, 'owner', {
        mode: 'VIDEO',
        startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      });
      expect(video.status).toBe(422);
      expect(video.body.error.code).toBe('RECRUIT_VIDEO_UNAVAILABLE');
      const at = new Date(Date.now() + 2 * 86_400_000);
      const iv = await api('post', `${rc(c)}/interviews`, 'owner', {
        mode: 'IN_PERSON',
        startsAt: at.toISOString(),
        durationMinutes: 30,
        location: 'At the salon',
      });
      expect(iv.status).toBe(201);
      expect(iv.body.can.confirm).toBe(false);
      expect(
        (
          await api(
            'post',
            `${rc(c)}/interviews/${iv.body.id}/decision`,
            'owner',
            { action: 'CONFIRM', version: 1 },
          )
        ).status,
      ).toBe(409);
      // The professional proposes another time; then the owner confirms version 2.
      const later = new Date(at.getTime() + 3_600_000);
      const rs = await api(
        'post',
        `${rc(c)}/interviews/${iv.body.id}/reschedule`,
        'p8',
        { mode: 'PHONE', startsAt: later.toISOString(), durationMinutes: 20 },
      );
      expect(rs.body).toMatchObject({
        version: 2,
        status: 'PROPOSED',
        proposedBy: 'PROFESSIONAL',
      });
      expect(
        (
          await api(
            'post',
            `${rc(c)}/interviews/${iv.body.id}/decision`,
            'owner',
            { action: 'CONFIRM', version: 1 },
          )
        ).status,
      ).toBe(409);
      expect(
        (
          await api(
            'post',
            `${rc(c)}/interviews/${iv.body.id}/decision`,
            'owner',
            { action: 'CONFIRM', version: 2 },
          )
        ).body.status,
      ).toBe('CONFIRMED');
      // Both calendars; one reminder.
      expect(
        (
          await api(
            'get',
            `connect/recruitment/salons/${ids.salon}/schedule`,
            'owner',
          )
        ).body.interviews.map((x: { id: string }) => x.id),
      ).toContain(iv.body.id);
      expect(
        (
          await api('get', 'connect/recruitment/me/schedule', 'p8')
        ).body.interviews.map((x: { id: string }) => x.id),
      ).toContain(iv.body.id);
      const soon = new Date(later.getTime() - 3_600_000);
      await ops.runDue(soon);
      await ops.runDue(soon);
      expect(
        await db.connectMessage.count({
          where: {
            conversationId: c,
            meta: {
              path: ['card', 'systemType'],
              equals: 'INTERVIEW_REMINDER',
            },
          },
        }),
      ).toBe(1);
      expect(
        (
          await api(
            'post',
            `${rc(c)}/interviews/${iv.body.id}/decision`,
            'p8',
            { action: 'CANCEL', reason: 'Got another job' },
          )
        ).body.status,
      ).toBe('CANCELLED');
      // The application moved through the pipeline and is in the Job applications category.
      const app0 = await db.connectJobApplication.findFirstOrThrow({
        where: { professionalId: uid.p8 },
      });
      expect(app0.status).toBe('INTERVIEW');
      expect(
        (await db.connectConversation.findUniqueOrThrow({ where: { id: c } }))
          .category,
      ).toBe('JOB_APPLICATIONS');
    });

    it('suggests a shift offer from message text without committing anything', async () => {
      await pro('p9');
      const c = await contact('p9', ids.job);
      await send('p9', c, 'Can you do Saturday 10 to 3 for 1000?');
      await new Promise((r) => setTimeout(r, 400));
      const s = await api('get', `${rc(c)}/suggestions`, 'owner');
      expect(s.body[0]).toMatchObject({
        kind: 'SHIFT_PROPOSAL',
        source: 'RULES',
        payload: { startTime: '10:00', endTime: '15:00', totalPaise: 100_000 },
      });
      expect(
        await db.connectOffer.count({ where: { conversationId: c } }),
      ).toBe(0);
      expect((await api('get', `${rc(c)}/suggestions`, 'p9')).body).toEqual([]);
    });

    it('is invisible when the recruitment flag is off', async () => {
      process.env.CONNECT_RECRUITMENT_ENABLED = 'false';
      try {
        expect((await api('get', 'connect/recruitment/jobs')).status).toBe(404);
        expect(
          (await api('get', `connect/conversations/${ids.conv}`, 'pro')).status,
        ).toBe(404);
        const inbox = await api(
          'get',
          `connect/salons/${ids.salon}/inbox`,
          'owner',
        );
        expect(
          inbox.body.conversations.map((c: { id: string }) => c.id),
        ).not.toContain(ids.conv);
      } finally {
        process.env.CONNECT_RECRUITMENT_ENABLED = 'true';
      }
    });
  },
);
