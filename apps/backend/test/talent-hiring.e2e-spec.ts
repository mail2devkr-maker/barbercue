import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { Role, SessionAudience, UserStatus } from '@barbercue/shared';

const FLAGS = ['FASTQUE_TALENT_ENABLED', 'TALENT_JOB_SEARCH_ENABLED', 'TALENT_EMPLOYER_HIRING_ENABLED', 'TALENT_PUBLIC_PROFILES_ENABLED'];
for (const f of FLAGS) process.env[f] = 'true';
delete process.env.TALENT_RECRUITMENT_MONETIZATION_ENABLED;
process.env.JWT_ACCESS_SECRET ??= 'talent-e2e-only-jwt-secret-not-production';
process.env.TOTP_ENCRYPTION_KEY ??= 'talent-e2e-only-encryption-secret-not-production';

import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { TokenService } from '../src/auth/services/token.service';
import { TalentHiringService } from '../src/talent/talent-hiring.service';

let disposable = false;
try {
  const u = new URL(process.env.DATABASE_URL ?? '');
  disposable = ['127.0.0.1', 'localhost'].includes(u.hostname) && u.pathname === '/talent_ci';
} catch {
  disposable = false;
}
const maybe = disposable ? describe : describe.skip;
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const soon = (h = 48) => new Date(Date.now() + h * 3_600_000).toISOString();

maybe('FastQue Talent phase 2: hiring (real AppModule, disposable PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let tokens: TokenService;
  let hiring: TalentHiringService;
  const run = randomUUID().slice(0, 8);
  const t: Record<string, string> = {};
  const uid: Record<string, string> = {};
  let emp: string;
  let other: string;
  let job: string;

  const api = (m: 'get' | 'post' | 'put' | 'delete', path: string, who: string) => request(app.getHttpServer())[m](`/api/v1/talent/${path}`).set('Authorization', `Bearer ${t[who]}`);
  async function user(label: string, roles: Role[], audience: SessionAudience) {
    const u = await prisma.user.create({ data: { phone: `+9196${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, phoneVerifiedAt: new Date(), status: UserStatus.ACTIVE, email: `hire-${run}-${label}@example.test`, roles: { create: roles.map((role) => ({ role })) } } });
    uid[label] = u.id;
    t[label] = tokens.signAccessToken(u.id, roles, audience);
  }
  const ok = async (r: request.Test, code = 200) => (await r.expect(code)).body;
  const vacancy = (over: object = {}) => ({ title: `Stylist ${run}`, profession: 'barber', jobType: 'FULL_TIME', city: `Hireville ${run}`, salaryMinPaise: 2_000_000, skills: [], description: 'Demo vacancy for an experienced barber in a busy salon.', workingHours: '10 to 7', workingDays: 'Tue to Sun', applyBy: inDays(20), ...over });
  const post = async (e: string, who: string, over: object = {}) => {
    const v = await ok(api('post', `employers/${e}/vacancies`, who).send(vacancy(over)), 201);
    await ok(api('post', `employers/${e}/vacancies/${v.id}/action`, who).send({ action: 'PUBLISH' }));
    return v.id as string;
  };
  const employer = async (who: string) => {
    const e = await ok(api('post', 'employers', who).send({ type: 'BRIDAL', displayName: `Biz ${run} ${who}`, contactName: 'Demo', contactPhone: '+919800000000', city: 'Hireville', addressLine: '1 Demo Road', authorized: true }), 201);
    await ok(api('post', `admin/employers/${e.id}/review`, 'admin').send({ status: 'APPROVED', note: 'demo check' }));
    return e.id as string;
  };
  const apply = async (who: string, v: string) => {
    await api('post', `jobs/${v}/apply`, who).send({}).expect(201);
    return (await ok(api('get', 'me/applications', who))).find((a: { vacancy: { id: string } }) => a.vacancy.id === v).id as string;
  };
  const stage = async (id: string) => (await prisma.talentApplication.findUniqueOrThrow({ where: { id } })).stage;
  const setStage = (id: string, s: string) => api('post', `employers/${emp}/applications/${id}/stage`, 'boss').send({ stage: s });
  const interview = (over: object = {}) => ({ startsAt: soon(), mode: 'IN_PERSON', location: 'Demo salon, Sector 18', durationMinutes: 30, ...over });
  const offer = (over: object = {}) => ({ salaryPaise: 2_200_000, payPeriod: 'MONTH', terms: 'Demo terms: monthly pay, weekly off.', workingHours: '10 to 7', joiningDate: inDays(5), replyBy: inDays(2), ...over });
  const past = (id: string, min: number) => prisma.talentInterview.update({ where: { id }, data: { startsAt: new Date(Date.now() - min * 60_000) } });

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
    await app.init();
    prisma = app.get(PrismaService);
    tokens = app.get(TokenService);
    hiring = app.get(TalentHiringService);
    for (const p of ['p1', 'p2', 'p3', 'p4', 'p5', 'boss', 'rival']) await user(p, [Role.CUSTOMER], SessionAudience.CUSTOMER);
    await user('admin', [Role.PLATFORM_ADMIN], SessionAudience.ADMIN);
    await user('recruiter', [Role.HR_ADMIN], SessionAudience.ADMIN);
    await user('lead', [Role.SALES_ADMIN], SessionAudience.ADMIN);
    await user('viewer', [Role.PLATFORM_VIEWER], SessionAudience.ADMIN);
    for (const p of ['p1', 'p2', 'p3', 'p4', 'p5']) {
      await ok(api('put', 'me', p).send({ fullName: `Demo ${p}`, dateOfBirth: '1996-02-02', city: 'Hireville', category: 'barber', experienceMonths: 24, employmentStatus: 'UNEMPLOYED', availability: ['PERMANENT'], consent: true }));
      await ok(api('put', 'me/privacy', p).send({ visibility: 'EMPLOYERS', showRates: false, showHistory: false, featuredOptIn: false, visibleToCurrentEmployer: false }));
    }
    emp = await employer('boss');
    other = await employer('rival');
    job = await post(emp, 'boss', { openings: 1 });
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
  });

  let a1: string;
  let iv: string;
  it('shows the board and private notes to this employer only', async () => {
    a1 = await apply('p1', job);
    expect((await ok(api('get', `employers/${emp}/board?vacancyId=${job}`, 'boss'))).items).toHaveLength(1);
    await api('get', `employers/${emp}/board`, 'rival').expect(404);
    await api('get', `employers/${other}/applications/${a1}`, 'rival').expect(404);
    await ok(api('post', `employers/${emp}/applications/${a1}/notes`, 'boss').send({ body: 'SECRET private remark' }), 201);
    await api('post', `employers/${emp}/applications/${a1}/notes`, 'p1').send({ body: 'x' }).expect(404);
    for (const path of ['me/applications', 'me/hiring', 'me/export']) expect(JSON.stringify(await ok(api('get', path, 'p1')))).not.toContain('SECRET');
  });

  it('schedules one interview, moves it and lets only the candidate answer', async () => {
    const base = `employers/${emp}/applications/${a1}/interviews`;
    await api('post', base, 'boss').send(interview({ startsAt: soon(-1) })).expect(422);
    await api('post', base, 'rival').send(interview()).expect(404);
    const two = await Promise.all([api('post', base, 'boss').send(interview()), api('post', base, 'boss').send(interview())]);
    expect(two.map((r) => r.status).sort()).toEqual([201, 409]);
    iv = (await ok(api('get', 'me/hiring', 'p1'))).interviews[0].id;
    expect(await stage(a1)).toBe('INTERVIEW_SCHEDULED');
    await api('post', `me/hiring/interviews/${iv}/reply`, 'p2').send({ reply: 'CONFIRMED' }).expect(404);
    await ok(api('post', `me/hiring/interviews/${iv}/reply`, 'p1').send({ reply: 'RESCHEDULE_REQUESTED', note: 'Evening please' }));
    await ok(api('put', `employers/${emp}/interviews/${iv}`, 'boss').send(interview({ startsAt: soon(52) })));
    expect((await ok(api('get', 'me/hiring', 'p1'))).interviews[0].reply).toBe('PENDING');
    await ok(api('post', `me/hiring/interviews/${iv}/reply`, 'p1').send({ reply: 'CONFIRMED' }));
    await api('post', `employers/${emp}/applications/${a1}/offers`, 'boss').send(offer()).expect(409); // interview still open
  });

  it('reminds both sides once', async () => {
    await prisma.talentInterview.update({ where: { id: iv }, data: { startsAt: new Date(Date.now() + 2 * 3_600_000) } });
    await Promise.all([hiring.runDue(), hiring.runDue()]);
    const n = await prisma.notificationDelivery.count({ where: { dedupeKey: { contains: `${iv}:remind` }, channel: 'IN_APP' } });
    expect(n).toBe(2);
  });

  it('never lets an employer fake a no-show, and lets the candidate contest one', async () => {
    const close = (b: object) => api('post', `employers/${emp}/interviews/${iv}/close`, 'boss').send(b);
    await close({ outcome: 'COMPLETED', result: 'PASS' }).expect(409); // not started
    await close({ outcome: 'NO_SHOW' }).expect(400); // reason required
    await past(iv, 5);
    await close({ outcome: 'NO_SHOW', reason: 'absent' }).expect(409); // 15 minutes
    await past(iv, 30);
    await ok(api('post', `me/hiring/interviews/${iv}/attended`, 'p1'));
    await close({ outcome: 'NO_SHOW', reason: 'absent' }).expect(409); // candidate says attended
    await prisma.talentInterview.update({ where: { id: iv }, data: { attendedConfirmedAt: null } });
    await ok(close({ outcome: 'NO_SHOW', reason: 'absent' }));
    expect(await stage(a1)).toBe('NO_SHOW');
    await ok(api('post', `me/hiring/interviews/${iv}/contest`, 'p1').send({ reason: 'I was there at 10:05' }));
    expect(await stage(a1)).toBe('UNDER_REVIEW');
    expect((await ok(api('get', 'admin/hiring/interviews?status=DISPUTED', 'viewer'))).items.some((x: { id: string }) => x.id === iv)).toBe(true);
  });

  it('keeps results and assessment scores with the employer', async () => {
    await ok(api('post', `employers/${emp}/applications/${a1}/interviews`, 'boss').send(interview()), 201);
    const i2 = (await prisma.talentInterview.findFirstOrThrow({ where: { applicationId: a1, status: 'SCHEDULED' } })).id;
    await past(i2, 40);
    await ok(api('post', `employers/${emp}/interviews/${i2}/close`, 'boss').send({ outcome: 'COMPLETED', result: 'PASS', note: 'SECRET result note' }));
    await ok(api('post', `employers/${emp}/applications/${a1}/assessments`, 'boss').send({ title: 'Fade haircut' }), 201);
    const x = (await prisma.talentAssessment.findFirstOrThrow({ where: { applicationId: a1 } })).id;
    const res = { scores: [{ skill: 'Fade', score: 4 }], result: 'PASS', note: 'SECRET score note' };
    await api('post', `employers/${other}/assessments/${x}/result`, 'rival').send(res).expect(404);
    await ok(api('post', `employers/${emp}/assessments/${x}/result`, 'boss').send(res));
    await api('post', `employers/${emp}/assessments/${x}/result`, 'boss').send(res).expect(409);
    const mine = await ok(api('get', 'me/hiring', 'p1'));
    expect(JSON.stringify(mine)).not.toContain('SECRET');
    expect(mine.assessments[0]).toMatchObject({ scores: [], result: null });
    expect(mine.interviews.every((i: { result: null }) => i.result === null)).toBe(true);
  });

  let o1: string;
  it('makes one live offer, never below the advertised pay', async () => {
    const base = `employers/${emp}/applications/${a1}/offers`;
    await api('post', base, 'boss').send(offer({ salaryPaise: 1_000_000 })).expect(422);
    await api('post', base, 'boss').send(offer({ replyBy: inDays(9) })).expect(400);
    const two = await Promise.all([api('post', base, 'boss').send(offer()), api('post', base, 'boss').send(offer())]);
    expect(two.map((r) => r.status).sort()).toEqual([201, 409]);
    o1 = (await ok(api('get', 'me/hiring', 'p1'))).offers[0].id;
    await api('post', `me/hiring/offers/${o1}/reply`, 'p2').send({ accept: true }).expect(404);
    await api('post', `me/hiring/offers/${o1}/reply`, 'boss').send({ accept: true }).expect(404);
    for (const s of ['OFFER_ACCEPTED', 'JOINED', 'PLACEMENT_CONFIRMED']) await setStage(a1, s).expect(409);
    await api('post', `employers/${emp}/applications/${a1}/start`, 'boss').send({ startDate: inDays(0) }).expect(409);
  });

  it('never fills a job beyond its openings, even when two accept at once', async () => {
    const a2 = await apply('p2', job);
    await ok(setStage(a2, 'SHORTLISTED'));
    await ok(api('post', `employers/${emp}/applications/${a2}/offers`, 'boss').send(offer()), 201);
    const o2 = (await ok(api('get', 'me/hiring', 'p2'))).offers[0].id;
    const both = await Promise.all([api('post', `me/hiring/offers/${o1}/reply`, 'p1').send({ accept: true }), api('post', `me/hiring/offers/${o2}/reply`, 'p2').send({ accept: true })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    // Continue with whoever won.
    if (both[0].status !== 200) {
      [uid.p1, uid.p2, t.p1, t.p2] = [uid.p2, uid.p1, t.p2, t.p1];
      [a1, o1] = [a2, o2];
    }
    expect(await stage(a1)).toBe('OFFER_ACCEPTED');
    expect(await prisma.talentPlacement.count({ where: { application: { vacancyId: job } } })).toBe(1);
  });

  it('confirms a hire only when both sides state the same start date', async () => {
    const p = await prisma.talentPlacement.findUniqueOrThrow({ where: { applicationId: a1 } });
    const boss = (d: string) => api('post', `employers/${emp}/applications/${a1}/start`, 'boss').send({ startDate: d });
    const me = (d: string) => api('post', `me/hiring/placements/${p.id}/start`, 'p1').send({ startDate: d });
    await boss(inDays(2)).expect(422);
    await ok(boss(inDays(0)));
    expect(await stage(a1)).toBe('OFFER_ACCEPTED'); // employer alone proves nothing
    await api('post', `me/hiring/placements/${p.id}/start`, 'p2').send({ startDate: inDays(0) }).expect(404);
    await ok(me(inDays(-1)));
    expect(await stage(a1)).toBe('JOINED'); // dates differ
    await api('post', `employers/${emp}/applications/${a1}/cancel-joining`, 'boss').send({ reason: 'changed mind' }).expect(409);
    await ok(me(inDays(0)));
    expect(await stage(a1)).toBe('PLACEMENT_CONFIRMED');
    await boss(inDays(-1)).expect(409);
    expect((await ok(api('get', `employers/${emp}/hiring`, 'boss'))).placements[0].status).toBe('CONFIRMED');
    await expect(prisma.talentPlacement.update({ where: { id: p.id }, data: { professionalStartDate: null } })).rejects.toThrow();
    await api('post', `me/applications/${a1}/withdraw`, 'p1').expect(409);
    // Hiring never touches the salon roster.
    expect(await prisma.salonStaff.count({ where: { userId: uid.p1 } })).toBe(0);
  });

  it('expires offers, and supports declining, withdrawing and cancelling a joining', async () => {
    const v = await post(emp, 'boss', { openings: 3 });
    const a = await apply('p3', v);
    await ok(setStage(a, 'SHORTLISTED'));
    const make = async () => {
      await ok(api('post', `employers/${emp}/applications/${a}/offers`, 'boss').send(offer()), 201);
      return (await prisma.talentOffer.findFirstOrThrow({ where: { applicationId: a, status: 'SENT' } })).id;
    };
    const e = await make();
    await prisma.talentOffer.update({ where: { id: e }, data: { replyBy: new Date(inDays(-3)) } });
    await api('post', `me/hiring/offers/${e}/reply`, 'p3').send({ accept: true }).expect(409);
    await hiring.runDue();
    expect(await stage(a)).toBe('SHORTLISTED');
    const w = await make();
    await ok(api('post', `employers/${emp}/offers/${w}/withdraw`, 'boss').send({ reason: 'Budget' }));
    await api('post', `me/hiring/offers/${w}/reply`, 'p3').send({ accept: true }).expect(409);
    const d = await make();
    await ok(api('post', `me/hiring/offers/${d}/reply`, 'p3').send({ accept: false, reason: 'Too far' }));
    expect(await stage(a)).toBe('OFFER_DECLINED');
    await ok(setStage(a, 'SHORTLISTED'));
    const y = await make();
    await ok(api('post', `me/hiring/offers/${y}/reply`, 'p3').send({ accept: true }));
    const p = await prisma.talentPlacement.findUniqueOrThrow({ where: { applicationId: a } });
    await ok(api('post', `me/hiring/placements/${p.id}/cancel`, 'p3').send({ reason: 'Family reasons' }));
    expect(await stage(a)).toBe('JOINING_CANCELLED');
  });

  it('cancels pending interviews and offers when someone withdraws, is rejected or the job closes', async () => {
    const v = await post(emp, 'boss', { openings: 5 });
    const [w, r, c] = [await apply('p3', v), await apply('p4', v), await apply('p5', v)];
    for (const a of [w, r, c]) await ok(api('post', `employers/${emp}/applications/${a}/interviews`, 'boss').send(interview()), 201);
    await ok(api('post', `me/applications/${w}/withdraw`, 'p3'));
    await ok(setStage(r, 'REJECTED'));
    await ok(api('post', `employers/${emp}/vacancies/${v}/action`, 'boss').send({ action: 'CLOSE' }));
    expect(await stage(c)).toBe('POSITION_CLOSED');
    expect(await prisma.talentInterview.count({ where: { application: { vacancyId: v }, status: 'SCHEDULED' } })).toBe(0);
  });

  let req: string;
  let live: string;
  it('runs assisted hiring with recruiter roles and no unapproved fee', async () => {
    live = await post(emp, 'boss', { openings: 2 });
    const body = { profession: 'barber', requirement: 'Demo: need one barber with two years experience', count: 1, city: 'Hireville', salaryMinPaise: 2_000_000, vacancyId: live };
    await api('post', `employers/${other}/managed`, 'rival').send(body).expect(404); // not their vacancy
    req = (await ok(api('post', `employers/${emp}/managed`, 'boss').send(body), 201)).id;
    await api('get', 'admin/hiring/requests', 'recruiter').expect(403);
    await api('post', 'admin/hiring/staff', 'lead').send({ email: `hire-${run}-recruiter@example.test`, role: 'RECRUITER' }).expect(403);
    await api('post', 'admin/hiring/staff', 'admin').send({ email: `hire-${run}-p1@example.test`, role: 'RECRUITER' }).expect(404); // not internal
    await ok(api('post', 'admin/hiring/staff', 'admin').send({ email: `hire-${run}-recruiter@example.test`, role: 'RECRUITER' }), 201);
    await ok(api('post', 'admin/hiring/staff', 'admin').send({ email: `hire-${run}-lead@example.test`, role: 'RECRUITMENT_ADMIN' }), 201);
    const put = (who: string, b: object) => api('put', `admin/hiring/requests/${req}`, who).send({ note: 'SECRET working note', ...b });
    await put('recruiter', { status: 'ACCEPTED' }).expect(404); // not assigned yet
    await put('lead', { feePaise: 99_900 }).expect(409); // monetization off
    await put('lead', { replacementDays: 10 }).expect(400);
    await put('lead', { status: 'FULFILLED' }).expect(409);
    await ok(put('lead', { status: 'ACCEPTED', recruiterUserId: uid.recruiter, replacementDays: 30, replacementCost: 'FREE' }));
    await put('recruiter', { replacementDays: 45 }).expect(403);
    await ok(put('recruiter', { status: 'SOURCING' }));
    const seen = await ok(api('get', `employers/${emp}/managed`, 'boss'));
    expect(seen[0]).toMatchObject({ status: 'SOURCING', replacementDays: 30, feePaise: null, recruiterUserId: null });
    expect(JSON.stringify(seen)).not.toContain('SECRET');
    await api('get', `employers/${emp}/managed`, 'rival').expect(404);
  });

  it('invites only discoverable people, who decide for themselves', async () => {
    const ids: Record<string, string> = {};
    for (const p of ['p4', 'p5']) ids[p] = (await ok(api('get', 'me', p))).id;
    const inv = (pid: string, who = 'recruiter') => api('post', `admin/hiring/requests/${req}/invitations`, who).send({ professionalId: pid, vacancyId: live });
    await ok(api('put', 'me/privacy', 'p5').send({ visibility: 'PRIVATE', showRates: false, showHistory: false, featuredOptIn: false, visibleToCurrentEmployer: false }));
    const found = await ok(api('get', `admin/hiring/requests/${req}/professionals`, 'recruiter'));
    expect(found.items.map((x: { id: string }) => x.id)).not.toContain(ids.p5);
    expect(JSON.stringify(found)).not.toContain('+9196');
    await inv(ids.p5).expect(404);
    await ok(inv(ids.p4), 201);
    await inv(ids.p4).expect(409);
    expect((await ok(api('get', `employers/${emp}/board?vacancyId=${live}`, 'boss'))).items).toHaveLength(0);
    const i = (await ok(api('get', 'me/hiring', 'p4'))).invitations[0].id;
    await api('post', `me/hiring/invitations/${i}/reply`, 'p5').send({ accept: true }).expect(404);
    await ok(api('post', `me/hiring/invitations/${i}/reply`, 'p4').send({ accept: true }));
    expect((await ok(api('get', `employers/${emp}/board?vacancyId=${live}`, 'boss'))).items).toHaveLength(1);
  });

  it('counts an assisted hire only when confirmed, and opens the agreed replacement period', async () => {
    const a = (await prisma.talentApplication.findFirstOrThrow({ where: { vacancyId: live, professional: { userId: uid.p4 } } })).id;
    await ok(setStage(a, 'SHORTLISTED'));
    await ok(api('post', `employers/${emp}/applications/${a}/offers`, 'boss').send(offer()), 201);
    const o = (await ok(api('get', 'me/hiring', 'p4'))).offers[0].id;
    await ok(api('post', `me/hiring/offers/${o}/reply`, 'p4').send({ accept: true }));
    const p = await prisma.talentPlacement.findUniqueOrThrow({ where: { applicationId: a } });
    expect(p.requestId).toBe(req);
    const step = (b: object) => api('put', `admin/hiring/requests/${req}`, 'lead').send({ note: 'next step', ...b });
    await step({ replacementDays: 7 }).expect(409); // terms fixed
    for (const s of ['INTERVIEWING', 'OFFER', 'JOINING']) await ok(step({ status: s }));
    await step({ status: 'FULFILLED' }).expect(409);
    await ok(api('post', `employers/${emp}/applications/${a}/start`, 'boss').send({ startDate: inDays(0) }));
    await ok(api('post', `me/hiring/placements/${p.id}/start`, 'p4').send({ startDate: inDays(0) }));
    await ok(step({ status: 'FULFILLED' }));
    const rep = () => api('post', `employers/${emp}/placements/${p.id}/replacement`, 'boss').send({ reason: 'Left after a week' });
    await api('post', `employers/${other}/placements/${p.id}/replacement`, 'rival').send({ reason: 'xxx' }).expect(404);
    await ok(rep());
    await rep().expect(409);
    expect((await ok(api('get', `employers/${emp}/managed`, 'boss')))[0].status).toBe('REPLACEMENT');
    await api('post', `admin/hiring/placements/${p.id}/replacement`, 'recruiter').send({ approve: true, note: 'agreed' }).expect(403);
    await ok(api('post', `admin/hiring/placements/${p.id}/replacement`, 'lead').send({ approve: true, note: 'agreed' }));
    await ok(api('delete', `admin/hiring/staff/${uid.recruiter}`, 'admin'));
    await api('get', 'admin/hiring/requests', 'recruiter').expect(403);
  });

  it('lets running hires finish with posting off, admins act with Talent off, and erasure clean up', async () => {
    const v = await post(emp, 'boss', { openings: 2 });
    const a = await apply('p2', v);
    await ok(setStage(a, 'SHORTLISTED'));
    process.env.TALENT_EMPLOYER_HIRING_ENABLED = 'false';
    await ok(api('post', `employers/${emp}/applications/${a}/offers`, 'boss').send(offer()), 201);
    await api('post', `employers/${emp}/managed`, 'boss').send({}).expect(404);
    const o = await prisma.talentOffer.findFirstOrThrow({ where: { applicationId: a } });
    await ok(api('post', `me/hiring/offers/${o.id}/reply`, 'p2').send({ accept: true }));
    const p = await prisma.talentPlacement.findUniqueOrThrow({ where: { applicationId: a } });
    process.env.FASTQUE_TALENT_ENABLED = 'false';
    await api('get', 'me/hiring', 'p2').expect(404);
    await api('post', `admin/hiring/placements/${p.id}/cancel`, 'viewer').send({ note: 'stuck hire' }).expect(403);
    await ok(api('post', `admin/hiring/placements/${p.id}/cancel`, 'admin').send({ note: 'stuck hire' }));
    for (const f of FLAGS) process.env[f] = 'true';
    const v2 = await post(emp, 'boss', {});
    const b = await apply('p5', v2);
    await ok(api('post', `employers/${emp}/applications/${b}/notes`, 'boss').send({ body: 'About this person' }), 201);
    await ok(api('post', `employers/${emp}/applications/${b}/interviews`, 'boss').send(interview()), 201);
    await ok(api('delete', 'me', 'p5'));
    expect(await stage(b)).toBe('WITHDRAWN');
    expect(await prisma.talentApplicationNote.count({ where: { applicationId: b } })).toBe(0);
    expect(await prisma.talentInterview.count({ where: { applicationId: b, status: 'SCHEDULED' } })).toBe(0);
  });
});
