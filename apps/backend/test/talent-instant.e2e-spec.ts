import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { istDay, Role, SessionAudience, talentShiftPay, UserStatus } from '@barbercue/shared';

const FLAGS = ['FASTQUE_TALENT_ENABLED', 'TALENT_JOB_SEARCH_ENABLED', 'TALENT_EMPLOYER_HIRING_ENABLED', 'TALENT_PUBLIC_PROFILES_ENABLED', 'TALENT_INSTANT_HIRING_ENABLED'];
for (const f of FLAGS) process.env[f] = 'true';
process.env.JWT_ACCESS_SECRET ??= 'talent-e2e-only-jwt-secret-not-production';
process.env.TOTP_ENCRYPTION_KEY ??= 'talent-e2e-only-encryption-secret-not-production';

import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { TokenService } from '../src/auth/services/token.service';
import { TalentInstantService } from '../src/talent/talent-instant.service';

let disposable = false;
try {
  const u = new URL(process.env.DATABASE_URL ?? '');
  disposable = ['127.0.0.1', 'localhost'].includes(u.hostname) && u.pathname === '/talent_ci';
} catch {
  disposable = false;
}
const maybe = disposable ? describe : describe.skip;
const H = 3_600_000;
const at = (h: number) => new Date(Date.now() + h * H).toISOString();

maybe('FastQue Talent phase 3: instant hiring (real AppModule, disposable PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let tokens: TokenService;
  let instant: TalentInstantService;
  const run = randomUUID().slice(0, 8);
  const city = `Shiftpur ${run}`;
  const t: Record<string, string> = {};
  const uid: Record<string, string> = {};
  const pid: Record<string, string> = {};
  let emp: string;
  let rival: string;

  const api = (m: 'get' | 'post' | 'put' | 'delete', path: string, who: string) => request(app.getHttpServer())[m](`/api/v1/talent/${path}`).set('Authorization', `Bearer ${t[who]}`);
  const ok = async (r: request.Test, code = 200) => {
    const res = await r;
    if (res.status !== code) throw new Error(`expected ${code} got ${res.status}: ${JSON.stringify(res.body)}`);
    return res.body;
  };
  async function user(label: string, roles: Role[], audience: SessionAudience) {
    const u = await prisma.user.create({ data: { phone: `+9195${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, phoneVerifiedAt: new Date(), status: UserStatus.ACTIVE, email: `shift-${run}-${label}@example.test`, roles: { create: roles.map((role) => ({ role })) } } });
    uid[label] = u.id;
    t[label] = tokens.signAccessToken(u.id, roles, audience);
  }
  const employer = async (who: string) => {
    const e = await ok(api('post', 'employers', who).send({ type: 'SALON', displayName: `Salon ${run} ${who}`, contactName: 'Demo', contactPhone: '+919800000000', city, addressLine: '1 Demo Road', authorized: true }), 201);
    await ok(api('post', `admin/employers/${e.id}/review`, 'admin').send({ status: 'APPROVED', note: 'demo check' }));
    return e.id as string;
  };
  const shift = (over: object = {}) => ({ kind: 'HOURLY', title: 'Barber shift', profession: 'barber', description: 'Demo shift in a busy salon, haircuts and beard work.', city, addressLine: 'SECRET lane 7', startsAt: at(4), endsAt: at(8), payType: 'HOURLY', ratePaise: 20_000, overtimeRatePaise: 30_000, travelPaise: 10_000, lateCancelPaise: 25_000, freeCancelHours: 6, mode: 'SELECT', ...over });
  const post = (over: object = {}, who = 'boss', e = emp) => ok(api('post', `employers/${e}/instant`, who).send(shift(over)), 201).then((s) => s.id as string);
  const take = (who: string, sid: string) => api('post', `me/instant/shifts/${sid}/take`, who).send({});
  const accepted = async (who: string, over: object = {}) => (await ok(take(who, await post({ mode: 'INSTANT', ...over })), 201)).id as string;
  const st = async (id: string) => (await prisma.talentShiftBooking.findUniqueOrThrow({ where: { id } })).status;
  /** Moves a booking in time, as if hours had passed. */
  const move = (id: string, fromH: number, toH: number) => prisma.talentShiftBooking.update({ where: { id }, data: { startsAt: new Date(Date.now() + fromH * H), endsAt: new Date(Date.now() + toH * H) } });
  const day = { enabled: true, days: [0, 1, 2, 3, 4, 5, 6], fromMinute: 0, toMinute: 1439, travelKm: 10, cities: [city], emergency: true, alertsPerDay: 20, quietFrom: 0, quietTo: 0 };

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
    await app.init();
    prisma = app.get(PrismaService);
    tokens = app.get(TokenService);
    instant = app.get(TalentInstantService);
    for (const p of ['p1', 'p2', 'p3', 'p4', 'boss', 'riv']) await user(p, [Role.CUSTOMER], SessionAudience.CUSTOMER);
    await user('admin', [Role.PLATFORM_ADMIN], SessionAudience.ADMIN);
    await user('viewer', [Role.PLATFORM_VIEWER], SessionAudience.ADMIN);
    for (const p of ['p1', 'p2', 'p3', 'p4']) {
      pid[p] = (await ok(api('put', 'me', p).send({ fullName: `Shift ${p}`, dateOfBirth: '1996-02-02', city, category: 'barber', experienceMonths: 24, employmentStatus: 'SELF_EMPLOYED', availability: ['HOURLY'], consent: true }))).id;
    }
    emp = await employer('boss');
    rival = await employer('riv');
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
  });

  it('keeps availability honest: opt-in, expiring, coarse location', async () => {
    await api('put', 'me/instant/now', 'p1').send({ hours: 4 }).expect(409);
    await api('put', 'me/instant', 'p1').send({ ...day, fromMinute: 900, toMinute: 600 }).expect(400);
    const p = await ok(api('put', 'me/instant', 'p1').send({ ...day, lat: 28.612345, lng: 77.234567 }));
    expect(p).toMatchObject({ enabled: true, hasLocation: true });
    const row = await prisma.talentInstantProfile.findUniqueOrThrow({ where: { professionalId: pid.p1 } });
    expect([row.lat, row.lng]).toEqual([28.61, 77.23]);
    expect((await ok(api('put', 'me/instant/now', 'p1').send({ hours: 4 }))).availableNowUntil).toBeTruthy();
    await prisma.talentInstantProfile.update({ where: { professionalId: pid.p1 }, data: { expiresAt: new Date(Date.now() - H) } });
    expect((await ok(api('get', 'me/instant', 'p1'))).enabled).toBe(false);
    await ok(api('put', 'me/instant', 'p1').send(day)); // reconfirm
    await prisma.talentInstantProfile.update({ where: { professionalId: pid.p1 }, data: { lat: null, lng: null } });
  });

  it('validates shifts: lawful length, break, lead time, honest text, approved employer', async () => {
    const bad = (over: object) => api('post', `employers/${emp}/instant`, 'boss').send(shift(over));
    await bad({ endsAt: at(20) }).expect(400);
    await bad({ endsAt: at(10.5), breakMinutes: 0 }).expect(400); // long shift, no break
    await bad({ overtimeRatePaise: 100 }).expect(400);
    await bad({ startsAt: at(0.2), endsAt: at(2) }).expect(422);
    await bad({ startsAt: at(-2), endsAt: at(2), kind: 'EMERGENCY' }).expect(422);
    await bad({ description: 'Female only shift. Pay registration fee before joining.' }).expect(422);
    await api('post', `employers/${emp}/instant`, 'riv').send(shift()).expect(404);
    await ok(api('post', `employers/${emp}/instant`, 'boss').send(shift({ startsAt: at(0.2), endsAt: at(3), kind: 'EMERGENCY', city: 'Elsewhere' })), 201);
    const id = await post({ kind: 'MULTI_DAY', repeatDays: 3, startsAt: at(200), endsAt: at(204) });
    const s = await prisma.talentShift.findUniqueOrThrow({ where: { id } });
    expect(await prisma.talentShift.count({ where: { seriesId: s.seriesId } })).toBe(3);
  });

  it('alerts only people who opted in and fit, once, within their own limits', async () => {
    await ok(api('put', 'me/instant', 'p2').send({ ...day, emergency: false }));
    await ok(api('put', 'me/instant', 'p3').send({ ...day, cities: [], days: [(istDay(new Date(Date.now() + 4 * H)) + 3) % 7] }));
    const id = await post({ kind: 'EMERGENCY', mode: 'SELECT' });
    await new Promise((r) => setTimeout(r, 1500));
    const got = async (who: string) => prisma.notificationDelivery.count({ where: { userId: uid[who], dedupeKey: { startsWith: `talent.shift:match:${id}` }, channel: 'IN_APP' } });
    expect(await got('p1')).toBe(1);
    expect(await got('p2')).toBe(0); // opted out of emergencies
    expect(await got('p3')).toBe(0); // does not work that day
    expect(await got('p4')).toBe(0); // never opted in
    expect(await instant.alert(id)).toBe(0); // not twice
    await ok(api('put', 'me/instant', 'p1').send({ ...day, alertsPerDay: 1 }));
    const second = await post();
    await new Promise((r) => setTimeout(r, 1500));
    expect(await prisma.notificationDelivery.count({ where: { userId: uid.p1, dedupeKey: { startsWith: `talent.shift:match:${second}` } } })).toBe(0);
    await prisma.talentShift.updateMany({ where: { id: { in: [id, second] } }, data: { status: 'CANCELLED' } });
    await ok(api('put', 'me/instant', 'p1').send(day));
  });

  it('hides blocked employers, the exact address and private people', async () => {
    const id = await post();
    const list = async (who: string) => (await ok(api('get', `me/instant/shifts?city=${encodeURIComponent(city)}`, who))).items;
    expect(JSON.stringify(await list('p4'))).not.toContain('SECRET');
    expect((await list('p4')).map((s: { id: string }) => s.id)).toContain(id);
    await ok(api('put', `me/blocks/${emp}`, 'p4'));
    expect((await list('p4')).map((s: { id: string }) => s.id)).not.toContain(id);
    await take('p4', id).expect(404);
    await ok(api('delete', `me/blocks/${emp}`, 'p4'));
    await take('boss', id).expect(404);
    // Nearby shows only discoverable people, with whole kilometres.
    expect(await ok(api('get', `employers/${emp}/instant/nearby`, 'boss'))).toEqual([]);
    await ok(api('put', 'me/privacy', 'p1').send({ visibility: 'EMPLOYERS', showRates: false, showHistory: false, featuredOptIn: false, visibleToCurrentEmployer: false }));
    const near = await ok(api('get', `employers/${emp}/instant/nearby`, 'boss'));
    expect(near).toHaveLength(1);
    expect(JSON.stringify(near)).not.toContain('+9195');
    await ok(api('post', `employers/${emp}/instant/${id}/cancel`, 'boss').send({ reason: 'not needed' }));
  });

  it('is binding only after the professional accepts, and expires otherwise', async () => {
    const id = await post();
    const b = (await ok(take('p1', id), 201)).id;
    expect(await st(b)).toBe('APPLIED');
    await api('post', `bookings/${b}/select`, 'riv').send({}).expect(404);
    await api('post', `bookings/${b}/select`, 'p1').send({}).expect(404);
    expect((await ok(api('post', `bookings/${b}/select`, 'boss'))).status).toBe('SELECTED');
    expect((await ok(api('get', 'me/instant/bookings', 'p1'))).find((x: { id: string }) => x.id === b).addressLine).toBeNull();
    await api('post', `bookings/${b}/answer`, 'boss').send({ approve: true }).expect(404); // the employer cannot accept for them
    await prisma.talentShiftBooking.update({ where: { id: b }, data: { acceptBy: new Date(Date.now() - 1000) } });
    await api('post', `bookings/${b}/answer`, 'p1').send({ approve: true }).expect(409);
    await instant.runDue();
    expect(await st(b)).toBe('EXPIRED');
    await ok(take('p1', id), 201); // may ask again
    await ok(api('post', `bookings/${b}/select`, 'boss'));
    const mine = await ok(api('post', `bookings/${b}/answer`, 'p1').send({ approve: true }));
    expect(mine).toMatchObject({ status: 'ACCEPTED', addressLine: 'SECRET lane 7' });
    await ok(api('post', `bookings/${b}/cancel`, 'p1').send({ reason: 'cleanup' }));
  });

  it('never double-books a person or overfills a shift, under concurrency', async () => {
    const [a, b, c] = [await post({ mode: 'INSTANT' }), await post({ mode: 'INSTANT', startsAt: at(6), endsAt: at(9) }), await post({ mode: 'INSTANT', startsAt: at(8), endsAt: at(10) })];
    const r = await Promise.all([take('p1', a), take('p1', b)]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
    const one = await post({ mode: 'INSTANT', positions: 2, startsAt: at(20), endsAt: at(23) });
    const many = await Promise.all(['p1', 'p2', 'p3', 'p4'].map((p) => take(p, one)));
    expect(many.filter((x) => x.status === 201)).toHaveLength(2);
    expect((await prisma.talentShift.findUniqueOrThrow({ where: { id: one } })).status).toBe('FILLED');
    // Back to back is fine; the database refuses an overlap even if the application tried.
    if (r[0].status === 201) await take('p1', c).expect(201);
    const row = await prisma.talentShiftBooking.findFirstOrThrow({ where: { professionalId: pid.p1, status: 'ACCEPTED' } });
    const sid = await post({ startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString() });
    await expect(prisma.talentShiftBooking.create({ data: { shiftId: sid, professionalId: pid.p1, status: 'ACCEPTED', startsAt: row.startsAt, endsAt: row.endsAt, terms: {} } })).rejects.toThrow(/TALENT_SHIFT_OVERLAP/);
    await ok(api('post', 'me/instant/time-off', 'p4').send({ startsAt: at(40), endsAt: at(60) }), 201);
    await take('p4', await post({ mode: 'INSTANT', startsAt: at(45), endsAt: at(48) })).expect(409);
    await prisma.talentShiftBooking.updateMany({ where: { professional: { userId: { in: Object.values(uid) } } }, data: { status: 'CANCELLED_BY_PROFESSIONAL' } });
  });

  it('applies the disclosed cancellation terms and reopens the place', async () => {
    const free = await accepted('p1', { startsAt: at(48), endsAt: at(52) });
    const c = await ok(api('post', `bookings/${free}/cancel`, 'boss').send({ reason: 'Quiet day' }));
    expect(c).toMatchObject({ status: 'CANCELLED_BY_EMPLOYER', late: false, payment: null });
    const late = await accepted('p1');
    const d = await ok(api('post', `bookings/${late}/cancel`, 'boss').send({ reason: 'Short notice' }));
    expect(d).toMatchObject({ late: true, payment: { payablePaise: 25_000, status: 'PENDING' } });
    const mine = await accepted('p2');
    const x = await ok(api('post', `bookings/${mine}/cancel`, 'p2').send({ reason: 'Unwell today' }));
    expect(x).toMatchObject({ status: 'CANCELLED_BY_PROFESSIONAL', late: true, payment: null }); // workers never owe money
    const s = await ok(api('post', `bookings/${mine}/replacement`, 'boss'));
    expect(s).toMatchObject({ status: 'PUBLISHED', urgent: true });
    await api('post', `bookings/${mine}/replacement`, 'riv').send({}).expect(404);
    await ok(take('p3', s.id), 201);
  });

  let w: string;
  const worker = 'p4';
  it('checks in with a one-time code that works only for this person', async () => {
    w = await accepted(worker, { startsAt: at(72), endsAt: at(76) });
    await api('post', `bookings/${w}/code/in`, 'boss').send({}).expect(409); // too early
    await move(w, 0.25, 4.25);
    await api('post', `bookings/${w}/code/in`, worker).send({}).expect(404); // only the employer shows it
    const first = await ok(api('post', `bookings/${w}/code/in`, 'boss'));
    const { code } = await ok(api('post', `bookings/${w}/code/in`, 'boss'));
    expect(JSON.stringify(await prisma.talentAttendanceToken.findMany({ where: { bookingId: w } }))).not.toContain(code);
    const scan = (who: string, c: string) => api('post', 'bookings/scan', who).send({ code: c });
    await scan(worker, first.code).expect(422); // replaced
    await scan('p1', code).expect(422); // someone else's
    const both = await Promise.all([scan(worker, code), scan(worker, code)]);
    expect(both.map((r) => r.status).filter((s) => s === 200)).toHaveLength(1);
    expect(await st(w)).toBe('CHECKED_IN');
    await scan(worker, code).expect(409);
    await api('post', `bookings/${w}/cancel`, 'boss').send({ reason: 'too late now' }).expect(409);
    await api('post', `bookings/${w}/no-show`, 'boss').send({}).expect(409);
    await api('post', `bookings/${w}/start`, worker).send({}).expect(404);
    await ok(api('post', `bookings/${w}/start`, 'boss'));
    expect(await st(w)).toBe('STARTED');
  });

  it('pays overtime only when both agreed, and needs both sides for hours', async () => {
    const ext = await ok(api('post', `bookings/${w}/extension`, worker).send({ minutes: 60 }), 201);
    const ch = ext.changes[0].id;
    await api('post', `bookings/changes/${ch}`, worker).send({ approve: true }).expect(409); // not their own request
    await api('post', `bookings/changes/${ch}`, 'riv').send({ approve: true }).expect(404);
    await ok(api('post', `bookings/changes/${ch}`, 'boss').send({ approve: true }));
    await api('post', `bookings/${w}/hours`, 'boss').send({ breakMinutes: 0 }).expect(409); // not checked out
    // Pretend the shift ran 4 hours plus 90 minutes.
    await move(w, -5.5, -0.5);
    await prisma.talentAttendance.update({ where: { bookingId: w }, data: { inAt: new Date(Date.now() - 5.5 * H) } });
    const { code } = await ok(api('post', `bookings/${w}/code/out`, 'boss'));
    await ok(api('post', 'bookings/scan', worker).send({ code }));
    expect(await st(w)).toBe('STARTED'); // employer still has to confirm
    await api('post', `bookings/${w}/hours`, 'boss').send({ breakMinutes: 45 }).expect(422); // not agreed
    const done = await ok(api('post', `bookings/${w}/hours`, 'boss').send({ breakMinutes: 0 }));
    expect(done.status).toBe('PAYMENT_PENDING');
    // 4 h at 200 + only the agreed 60 of 90 extra minutes at 300 + travel 100
    expect(done.payment).toMatchObject({ basePaise: 80_000, overtimePaise: 30_000, travelPaise: 10_000, payablePaise: 120_000 });
    expect(talentShiftPay({ payType: 'FIXED', ratePaise: 5, overtimeRatePaise: 0, travelPaise: 0, scheduledMinutes: 60, workedMinutes: 999, approvedOvertimeMinutes: 0 }).payablePaise).toBe(5);
  });

  it('counts a payment only when the professional confirms it', async () => {
    const paid = (amountPaise: number, who = 'boss') => api('post', `bookings/${w}/paid`, who).send({ amountPaise, method: 'UPI_DIRECT', reference: 'demo-ref' });
    await paid(1000, worker).expect(404);
    await paid(130_000).expect(422);
    await ok(api('post', `bookings/${w}/incentive`, 'boss').send({ incentivePaise: 5_000 }));
    await api('post', `bookings/${w}/incentive`, 'boss').send({ incentivePaise: 0 }).expect(422);
    await ok(paid(100_000), 201);
    await paid(100_000).expect(422); // would exceed what is open
    const earn = () => ok(api('get', 'me/instant/earnings', worker));
    expect((await earn()).confirmedPaise).toBe(0);
    const entry = async (status: string) => (await prisma.talentPaymentEntry.findFirstOrThrow({ where: { payment: { bookingId: w }, status } })).id;
    const e1 = await entry('MARKED');
    await api('post', `bookings/payments/${e1}`, 'boss').send({ approve: true }).expect(404);
    const no = await ok(api('post', `bookings/payments/${e1}`, worker).send({ approve: false }));
    expect(no.payment).toMatchObject({ status: 'PENDING', balancePaise: 125_000 });
    await ok(paid(75_000), 201);
    const half = await ok(api('post', `bookings/payments/${await entry('MARKED')}`, worker).send({ approve: true }));
    expect(half).toMatchObject({ status: 'PAYMENT_PENDING', payment: { status: 'PARTIAL', balancePaise: 50_000 } });
    await ok(paid(50_000), 201);
    const full = await ok(api('post', `bookings/payments/${await entry('MARKED')}`, worker).send({ approve: true }));
    expect(full).toMatchObject({ status: 'CLOSED', payment: { status: 'CONFIRMED', balancePaise: 0 } });
    expect(await earn()).toMatchObject({ confirmedPaise: 125_000, awaitingPaise: 0 });
  });

  it('lets both sides agree a manual record when a phone fails', async () => {
    const b = await accepted('p1', { startsAt: at(100), endsAt: at(103) });
    await move(b, -4, -1);
    const fix = { inAt: at(-4), outAt: at(-1), breakMinutes: 0, reason: 'Phone battery died' };
    await api('post', `bookings/${b}/correction`, 'boss').send({ ...fix, outAt: at(5) }).expect(422);
    const r = await ok(api('post', `bookings/${b}/correction`, 'boss').send(fix), 201);
    await api('post', `bookings/${b}/correction`, 'p1').send(fix).expect(409); // one at a time
    await api('post', `bookings/changes/${r.changes[0].id}`, 'boss').send({ approve: true }).expect(409);
    expect(await st(b)).toBe('ACCEPTED'); // nothing changes on one side's word
    const done = await ok(api('post', `bookings/changes/${r.changes[0].id}`, 'p1').send({ approve: true }));
    expect(done).toMatchObject({ status: 'PAYMENT_PENDING', attendance: { workedMinutes: 180 }, payment: { basePaise: 60_000 } });
  });

  it('reports no-shows fairly, and a person decides disputes', async () => {
    const b = await accepted('p2', { startsAt: at(120), endsAt: at(124) });
    await api('post', `bookings/${b}/no-show`, 'boss').send({}).expect(409);
    await move(b, -1, 3);
    await ok(api('post', `bookings/${b}/no-show`, 'boss'));
    await api('post', `bookings/${b}/dispute`, 'riv').send({ reason: 'NO_SHOW_WRONG', details: 'I was not there' }).expect(404);
    const two = await Promise.all([1, 2].map(() => api('post', `bookings/${b}/dispute`, 'p2').send({ reason: 'NO_SHOW_WRONG', details: 'I waited outside for an hour' })));
    expect(two.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await st(b)).toBe('DISPUTED');
    const d = (await prisma.talentDispute.findFirstOrThrow({ where: { bookingId: b } })).id;
    const res = { payablePaise: 40_000, note: 'Photos show the professional was on site' };
    await api('post', `admin/instant/disputes/${d}/resolve`, 'viewer').send(res).expect(403);
    await api('post', `admin/instant/disputes/${d}/resolve`, 'boss').send(res).expect(403);
    const out = await ok(api('post', `admin/instant/disputes/${d}/resolve`, 'admin').send(res));
    expect(out).toMatchObject({ status: 'PAYMENT_PENDING', payment: { payablePaise: 40_000, status: 'PENDING' }, dispute: { status: 'RESOLVED' } });
    await api('post', `admin/instant/disputes/${d}/resolve`, 'admin').send(res).expect(409);
    const list = await ok(api('get', 'admin/instant/bookings?status=PAYMENT_PENDING', 'viewer'));
    expect(JSON.stringify(list)).not.toContain('+9195');
    // Employer who was not there: the disclosed amount becomes payable.
    const e = await accepted('p2', { startsAt: at(130), endsAt: at(133) });
    await move(e, -1, 2);
    const ns = await ok(api('post', `bookings/${e}/no-show`, 'p2'));
    expect(ns).toMatchObject({ status: 'NO_SHOW_EMPLOYER', payment: { payablePaise: 25_000 } });
  });

  it('freezes payment during a dispute and never reduces money already received', async () => {
    const b = await accepted('p3', { payType: 'FIXED', ratePaise: 60_000, overtimeRatePaise: 0, travelPaise: 0, startsAt: at(150), endsAt: at(152) });
    await move(b, -3, -1);
    const r = await ok(api('post', `bookings/${b}/correction`, 'p3').send({ inAt: at(-3), outAt: at(-1), breakMinutes: 0, reason: 'No code shown' }), 201);
    await ok(api('post', `bookings/changes/${r.changes[0].id}`, 'boss').send({ approve: true }));
    await ok(api('post', `bookings/${b}/paid`, 'boss').send({ amountPaise: 30_000, method: 'CASH' }), 201);
    const e = (await prisma.talentPaymentEntry.findFirstOrThrow({ where: { payment: { bookingId: b } } })).id;
    await ok(api('post', `bookings/payments/${e}`, 'p3').send({ approve: true }));
    await ok(api('post', `bookings/${b}/dispute`, 'p3').send({ reason: 'NOT_PAID', details: 'Only half was paid to me' }), 201);
    await api('post', `bookings/${b}/paid`, 'boss').send({ amountPaise: 30_000, method: 'CASH' }).expect(409);
    const d = (await prisma.talentDispute.findFirstOrThrow({ where: { bookingId: b } })).id;
    await api('post', `admin/instant/disputes/${d}/resolve`, 'admin').send({ payablePaise: 10_000, note: 'too low' }).expect(422);
    const out = await ok(api('post', `admin/instant/disputes/${d}/resolve`, 'admin').send({ payablePaise: 30_000, note: 'Agreed as settled' }));
    expect(out).toMatchObject({ status: 'DISPUTE_RESOLVED', payment: { status: 'RESOLVED' } });
  });

  it('sends one reminder and moves to arrival pending', async () => {
    const b = await accepted('p3', { startsAt: at(170), endsAt: at(173) });
    await move(b, 0.5, 3.5);
    await Promise.all([instant.runDue(), instant.runDue()]);
    expect(await st(b)).toBe('ARRIVAL_PENDING');
    expect(await prisma.notificationDelivery.count({ where: { dedupeKey: { startsWith: `talent.shift:${b}:reminder` }, channel: 'IN_APP' } })).toBe(1);
    await ok(api('post', `bookings/${b}/cancel`, 'p3').send({ reason: 'cleanup' }));
  });

  it('switches off new shifts while agreed ones finish, and protects erasure', async () => {
    const open = await post({ mode: 'INSTANT', startsAt: at(190), endsAt: at(193) });
    const b = await accepted('p1', { startsAt: at(180), endsAt: at(183) });
    process.env.TALENT_INSTANT_HIRING_ENABLED = 'false';
    await api('post', `employers/${emp}/instant`, 'boss').send(shift()).expect(404);
    await take('p1', open).expect(404);
    await api('get', 'me/instant/shifts', 'p1').expect(404);
    expect((await ok(api('get', 'me/instant/bookings', 'p1'))).length).toBeGreaterThan(0);
    await move(b, 0.2, 3);
    const { code } = await ok(api('post', `bookings/${b}/code/in`, 'boss'));
    await ok(api('post', 'bookings/scan', 'p1').send({ code }));
    process.env.FASTQUE_TALENT_ENABLED = 'false';
    await api('get', 'me/instant/bookings', 'p1').expect(404);
    await ok(api('get', 'admin/instant/bookings', 'viewer'));
    for (const f of FLAGS) process.env[f] = 'true';
    await api('delete', 'me', 'p1').expect(409); // mid-shift
    await ok(api('post', `bookings/${b}/dispute`, 'p1').send({ reason: 'UNSAFE_WORK', details: 'Unsafe equipment on site' }), 201);
    await ok(api('post', 'admin/instant/disputes/' + (await prisma.talentDispute.findFirstOrThrow({ where: { bookingId: b } })).id + '/resolve', 'admin').send({ payablePaise: 0, note: 'Closed for cleanup' }));
    const other = await prisma.talentShiftBooking.count({ where: { professionalId: pid.p1, status: 'PAYMENT_PENDING' } });
    expect(other).toBe(1); // the manual record is still unpaid, so wages stay protected
    const fresh = await accepted('p4', { startsAt: at(210), endsAt: at(213) });
    await ok(api('delete', 'me', 'p4'));
    expect(await st(fresh)).toBe('CANCELLED_BY_PROFESSIONAL');
    expect(await prisma.talentInstantProfile.count({ where: { professionalId: pid.p4 } })).toBe(0);
    void rival;
  });
});
