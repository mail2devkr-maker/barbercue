import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { Role, SessionAudience, UserStatus } from '@barbercue/shared';

const FLAGS = ['FASTQUE_TALENT_ENABLED', 'TALENT_JOB_SEARCH_ENABLED', 'TALENT_EMPLOYER_HIRING_ENABLED', 'TALENT_PUBLIC_PROFILES_ENABLED', 'TALENT_INSTANT_HIRING_ENABLED'];
for (const f of FLAGS) process.env[f] = 'true';
delete process.env.TALENT_RECRUITMENT_MONETIZATION_ENABLED;
process.env.JWT_ACCESS_SECRET ??= 'talent-e2e-only-jwt-secret-not-production';
process.env.TOTP_ENCRYPTION_KEY ??= 'talent-e2e-only-encryption-secret-not-production';
process.env.PRIVATE_STORAGE_DIR ??= require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'talent-p4-'));

import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { TokenService } from '../src/auth/services/token.service';
import { TalentTrustService } from '../src/talent/talent-trust.service';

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
const day = (n: number) => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);

maybe('FastQue Talent phase 4: trust, field, fees, analytics (real AppModule, disposable PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let tokens: TokenService;
  let trust: TalentTrustService;
  const run = randomUUID().slice(0, 8);
  const city = `Trustpur ${run}`;
  const t: Record<string, string> = {};
  const uid: Record<string, string> = {};
  const phone: Record<string, string> = {};
  const pid: Record<string, string> = {};
  let emp: string;
  let other: string;

  const api = (m: 'get' | 'post' | 'put' | 'delete', path: string, who?: string) => {
    const r = request(app.getHttpServer())[m](`/api/v1/talent/${path}`);
    return who ? r.set('Authorization', `Bearer ${t[who]}`) : r;
  };
  const ok = async (r: request.Test, code = 200) => {
    const res = await r;
    if (res.status !== code) throw new Error(`expected ${code} got ${res.status}: ${JSON.stringify(res.body)}`);
    return res.body;
  };
  async function user(label: string, roles: Role[], audience: SessionAudience, verified = true) {
    phone[label] = `+9194${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    const u = await prisma.user.create({ data: { phone: phone[label], phoneVerifiedAt: verified ? new Date() : null, status: UserStatus.ACTIVE, email: `trust-${run}-${label}@example.test`, roles: { create: roles.map((role) => ({ role })) } } });
    uid[label] = u.id;
    t[label] = tokens.signAccessToken(u.id, roles, audience);
  }
  const profile = (name: string) => ({ fullName: name, dateOfBirth: '1995-05-05', city, category: 'barber', experienceMonths: 30, employmentStatus: 'UNEMPLOYED', availability: ['PERMANENT'], consent: true });
  const employer = async (who: string) => {
    const e = await ok(api('post', 'employers', who).send({ type: 'SALON', displayName: `Salon ${run} ${who}`, contactName: 'Demo', contactPhone: '+919800000000', city, addressLine: '1 Demo Road', authorized: true }), 201);
    await ok(api('post', `admin/employers/${e.id}/review`, 'admin').send({ status: 'APPROVED', note: 'demo check' }));
    return e.id as string;
  };
  /** A confirmed hire between `who` and the main employer: the real path, both sides confirming. */
  async function hire(who: string) {
    const v = await ok(api('post', `employers/${emp}/vacancies`, 'boss').send({ title: `Barber ${run}`, profession: 'barber', jobType: 'FULL_TIME', city, salaryMinPaise: 2_000_000, description: 'Demo vacancy for a barber in a busy salon, full time.', workingHours: '10 to 7', workingDays: 'Tue to Sun', applyBy: day(20) }), 201);
    await ok(api('post', `employers/${emp}/vacancies/${v.id}/action`, 'boss').send({ action: 'PUBLISH' }));
    await ok(api('post', `jobs/${v.id}/apply`, who).send({}), 201);
    const a = (await prisma.talentApplication.findFirstOrThrow({ where: { vacancyId: v.id } })).id;
    await ok(api('post', `employers/${emp}/applications/${a}/stage`, 'boss').send({ stage: 'SHORTLISTED' }));
    await ok(api('post', `employers/${emp}/applications/${a}/offers`, 'boss').send({ salaryPaise: 2_100_000, payPeriod: 'MONTH', terms: 'Demo terms for this job.', workingHours: '10 to 7', joiningDate: day(3), replyBy: day(1) }), 201);
    const o = (await prisma.talentOffer.findFirstOrThrow({ where: { applicationId: a } })).id;
    await ok(api('post', `me/hiring/offers/${o}/reply`, who).send({ accept: true }));
    const p = await prisma.talentPlacement.findUniqueOrThrow({ where: { applicationId: a } });
    await ok(api('post', `employers/${emp}/applications/${a}/start`, 'boss').send({ startDate: day(0) }));
    await ok(api('post', `me/hiring/placements/${p.id}/start`, who).send({ startDate: day(0) }));
    return { placement: p.id, vacancy: v.id };
  }

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
    await app.init();
    prisma = app.get(PrismaService);
    tokens = app.get(TokenService);
    trust = app.get(TalentTrustService);
    for (const p of ['p1', 'p2', 'p3', 'boss', 'riv', 'newpro', 'newbiz']) await user(p, [Role.CUSTOMER], SessionAudience.CUSTOMER);
    await user('admin', [Role.PLATFORM_ADMIN], SessionAudience.ADMIN);
    await user('viewer', [Role.PLATFORM_VIEWER], SessionAudience.ADMIN);
    await user('officer', [Role.HR_ADMIN], SessionAudience.ADMIN);
    await user('support', [Role.SALES_ADMIN], SessionAudience.ADMIN);
    await user('finance', [Role.CO_FOUNDER], SessionAudience.ADMIN);
    await user('exec', [Role.FIELD_EXECUTIVE], SessionAudience.EMPLOYEE);
    await user('exec2', [Role.FIELD_EXECUTIVE], SessionAudience.EMPLOYEE);
    await prisma.employeeProfile.create({ data: { userId: uid.exec, employeeCode: `E-${run}`, fullName: 'Demo Executive' } });
    await prisma.employeeProfile.create({ data: { userId: uid.exec2, employeeCode: `F-${run}`, fullName: 'Other Executive' } });
    for (const p of ['p1', 'p2', 'p3']) pid[p] = (await ok(api('put', 'me', p).send(profile(`Trust ${p}`)))).id;
    emp = await employer('boss');
    other = await employer('riv');
    for (const [who, role] of [['officer', 'VERIFICATION_OFFICER'], ['support', 'SUPPORT'], ['finance', 'FINANCE']] as const)
      await ok(api('post', 'admin/hiring/staff', 'admin').send({ email: `trust-${run}-${who}@example.test`, role }), 201);
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
  });

  it('records checks, shows badges only while verified and in date, and keeps evidence private', async () => {
    await ok(api('put', 'me/skills', 'p1').send({ skills: ['Fade'] }));
    const file = await ok(api('post', 'me/files', 'p1').field('kind', 'CERTIFICATE').field('caption', 'Diploma').attach('file', Buffer.from('%PDF-1.4 demo'), 'c.pdf'), 201);
    const fileId = file.files.find((f: { kind: string }) => f.kind === 'CERTIFICATE').id;
    const p2file = (await prisma.talentFile.findFirst({ where: { professionalId: pid.p2 } }))?.id ?? randomUUID();
    await api('post', 'me/checks', 'p1').send({ type: 'SKILL', skill: 'Keratin', note: 'Please test my keratin work' }).expect(422);
    await api('post', 'me/checks', 'p1').send({ type: 'OWNERSHIP', note: 'Not for professionals' }).expect(422);
    await api('post', 'me/checks', 'p1').send({ type: 'CERTIFICATE', fileId: p2file, note: 'Someone else file' }).expect(404);
    const c = await ok(api('post', 'me/checks', 'p1').send({ type: 'CERTIFICATE', fileId, note: 'My academy diploma' }), 201);
    await api('post', 'me/checks', 'p1').send({ type: 'CERTIFICATE', note: 'Again' }).expect(409);
    const s = await ok(api('post', 'me/checks', 'p1').send({ type: 'SKILL', skill: 'Fade', note: 'Happy to do a trial' }), 201);
    await api('get', 'admin/trust/checks', 'support').expect(403);
    await api('get', 'admin/trust/checks', 'p1').expect(403);
    expect((await ok(api('get', 'admin/trust/checks', 'officer'))).items.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([c.id, s.id]));
    const ev = await ok(api('get', `admin/trust/checks/${c.id}/evidence`, 'officer'));
    expect(ev).toBeTruthy();
    await api('get', `admin/trust/checks/${c.id}/evidence`, 'support').expect(403);
    const decide = (id: string, b: object, who = 'officer') => api('post', `admin/trust/checks/${id}/decide`, who).send(b);
    await decide(c.id, { status: 'REVOKED', reason: 'not yet verified' }).expect(409);
    await ok(decide(c.id, { status: 'VERIFIED', reason: 'Called the academy' }));
    await ok(decide(s.id, { status: 'VERIFIED', reason: 'Practical trial passed' }));
    const pub = await ok(api('get', `employers/${emp}/professionals?city=${encodeURIComponent(city)}`, 'boss'));
    void pub;
    await ok(api('put', 'me/privacy', 'p1').send({ visibility: 'PUBLIC', publicConsent: true, showRates: false, showHistory: false, featuredOptIn: false, visibleToCurrentEmployer: false }));
    const slug = (await ok(api('get', 'me', 'p1'))).slug;
    expect((await ok(api('get', `public/professionals/${slug}`))).badges).toEqual(['CERTIFICATE', 'SKILL']);
    // Phone verified is not identity: no IDENTITY badge without a check.
    await prisma.talentVerification.update({ where: { id: c.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await ok(api('get', `public/professionals/${slug}`))).badges).toEqual(['SKILL']);
    await ok(decide(s.id, { status: 'REVOKED', reason: 'Trial video was not theirs' }));
    expect((await ok(api('get', `public/professionals/${slug}`))).badges).toEqual([]);
    await expect(prisma.talentVerification.create({ data: { type: 'IDENTITY', requestedById: uid.p1, status: 'VERIFIED' } })).rejects.toThrow();
  });

  it('never lets anyone verify themself, and gives employers their own checks', async () => {
    await ok(api('post', 'admin/hiring/staff', 'admin').send({ email: `trust-${run}-officer@example.test`, role: 'VERIFICATION_OFFICER' }), 201);
    const e = await ok(api('post', `employers/${emp}/checks`, 'boss').send({ type: 'OWNERSHIP', note: 'Shop licence in my name' }), 201);
    await api('post', `employers/${emp}/checks`, 'riv').send({ type: 'OWNERSHIP', note: 'Not my business' }).expect(404);
    await api('post', `employers/${emp}/checks`, 'boss').send({ type: 'IDENTITY', note: 'Not an employer check' }).expect(422);
    await prisma.talentEmployerMember.create({ data: { employerId: emp, userId: uid.officer, role: 'RECRUITER' } });
    await api('post', `admin/trust/checks/${e.id}/decide`, 'officer').send({ status: 'VERIFIED', reason: 'looks fine' }).expect(403);
    await prisma.talentEmployerMember.deleteMany({ where: { employerId: emp, userId: uid.officer } });
    await ok(api('post', `admin/trust/checks/${e.id}/decide`, 'admin').send({ status: 'VERIFIED', reason: 'Licence seen' }));
    const jobs = await ok(api('get', `public/jobs?city=${encodeURIComponent(city)}&verified=true`));
    void jobs;
    expect((await ok(api('get', `employers/${emp}`, 'boss'))).badges).toEqual(['OWNERSHIP']);
  });

  let hireId: string;
  it('allows reviews only after real work, double-blind, once', async () => {
    const h = await hire('p2');
    hireId = h.placement;
    const proRatings = { environment: 5, paymentReliability: 4, descriptionAccuracy: 5, conditions: 4, communication: 5 };
    const bossRatings = { skills: 4, punctuality: 5, communication: 4, conduct: 5, reliability: 4 };
    await api('post', 'me/reviews', 'p1').send({ engagement: 'HIRE', engagementId: hireId, ratings: proRatings }).expect(404);
    await api('post', `employers/${other}/reviews`, 'riv').send({ engagement: 'HIRE', engagementId: hireId, ratings: bossRatings }).expect(404);
    await api('post', 'me/reviews', 'p2').send({ engagement: 'HIRE', engagementId: hireId, ratings: bossRatings }).expect(422);
    expect((await ok(api('get', 'me/reviews', 'p2'))).reviewable[0]).toMatchObject({ engagementId: hireId, reviewed: false });
    await ok(api('post', 'me/reviews', 'p2').send({ engagement: 'HIRE', engagementId: hireId, ratings: proRatings, comment: 'PRO wrote this first' }), 201);
    await api('post', 'me/reviews', 'p2').send({ engagement: 'HIRE', engagementId: hireId, ratings: proRatings }).expect(409);
    // Hidden from the employer until they write theirs.
    expect(JSON.stringify(await ok(api('get', `employers/${emp}/reviews`, 'boss')))).not.toContain('PRO wrote');
    await ok(api('post', `employers/${emp}/reviews`, 'boss').send({ engagement: 'HIRE', engagementId: hireId, ratings: bossRatings, comment: 'EMPLOYER review' }), 201);
    const now = await ok(api('get', `employers/${emp}/reviews`, 'boss'));
    expect(now.received[0]).toMatchObject({ comment: 'PRO wrote this first', status: 'PUBLISHED' });
    const pub = await ok(api('get', `public/employers/${emp}/reviews`));
    expect(pub.summary).toMatchObject({ count: 1, average: null }); // fewer than three: no average
    expect(pub.items[0].aboutName).toBe('A professional');
    const rid = now.received[0].id;
    await ok(api('post', `employers/${emp}/reviews/${rid}/response`, 'boss').send({ response: 'Thank you for working with us' }));
    await api('post', `employers/${emp}/reviews/${rid}/response`, 'boss').send({ response: 'Again' }).expect(409);
    await api('post', `employers/${other}/reviews/${rid}/response`, 'riv').send({ response: 'Not mine' }).expect(404);
  });

  it('publishes a lone review after the blind window', async () => {
    const h = await hire('p3');
    await ok(api('post', 'me/reviews', 'p3').send({ engagement: 'HIRE', engagementId: h.placement, ratings: { environment: 2, paymentReliability: 2, descriptionAccuracy: 3, conditions: 2, communication: 3 } }), 201);
    const r = await prisma.talentReview.findFirstOrThrow({ where: { engagementId: h.placement } });
    expect(r.status).toBe('SUBMITTED');
    await prisma.talentReview.update({ where: { id: r.id }, data: { publishAt: new Date(Date.now() - 1000) } });
    await trust.sweep();
    expect((await prisma.talentReview.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('PUBLISHED');
  });

  it('moderates reported reviews and lets people appeal', async () => {
    const r = await prisma.talentReview.findFirstOrThrow({ where: { engagementId: hireId, authorParty: 'EMPLOYER' } });
    await ok(api('post', 'reports', 'p2').send({ targetType: 'REVIEW', targetId: r.id, reason: 'HARASSMENT', details: 'Untrue' }), 201);
    expect((await ok(api('get', 'admin/trust/reviews', 'support'))).items.map((x: { id: string }) => x.id)).toContain(r.id);
    await api('get', 'admin/trust/reviews', 'finance').expect(403);
    await ok(api('post', `admin/trust/reviews/${r.id}/moderate`, 'support').send({ status: 'HIDDEN', reason: 'Personal remarks' }));
    await api('post', 'me/appeals', 'p1').send({ subjectType: 'REVIEW', subjectId: r.id, reason: 'Not my review at all' }).expect(404);
    const a = await ok(api('post', `me/appeals`, 'boss').send({ subjectType: 'REVIEW', subjectId: r.id, reason: 'My review was fair and true' }), 201);
    await api('post', 'me/appeals', 'boss').send({ subjectType: 'REVIEW', subjectId: r.id, reason: 'My review was fair and true' }).expect(409);
    await ok(api('post', `admin/trust/appeals/${a.id}/decide`, 'support').send({ upheld: true, note: 'Remarks were about the work only' }));
    expect((await prisma.talentReview.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('PUBLISHED');
    // Restrictions: only an admin decides, never the person themself.
    await ok(api('post', `admin/professionals/${pid.p3}/review`, 'admin').send({ status: 'SUSPENDED', note: 'Demo restriction' }));
    const b = await ok(api('post', 'me/appeals', 'p3').send({ subjectType: 'RESTRICTION', subjectId: pid.p3, reason: 'I did nothing wrong here' }), 201);
    await api('post', `admin/trust/appeals/${b.id}/decide`, 'support').send({ upheld: true, note: 'support cannot' }).expect(403);
    await ok(api('post', `admin/trust/appeals/${b.id}/decide`, 'admin').send({ upheld: true, note: 'Reviewed: restriction lifted' }));
    expect((await prisma.talentProfessional.findUniqueOrThrow({ where: { id: pid.p3 } })).status).toBe('ACTIVE');
  });

  it('turns field registrations into profiles only with the person’s own consent', async () => {
    const body = { kind: 'PROFESSIONAL', phone: phone.newpro.slice(3), fullName: 'Field Demo', city, category: 'barber', experienceMonths: 12, skills: ['fade'] };
    await api('post', 'field/submissions', 'p1').send(body).expect(403);
    await api('post', 'field/submissions', 'admin').send(body).expect(403);
    const s = await ok(api('post', 'field/submissions', 'exec').send(body), 201);
    expect(s).toMatchObject({ status: 'PENDING_CONSENT', phoneMasked: expect.stringContaining('•') });
    await api('post', 'field/submissions', 'exec2').send(body).expect(409);
    const dup = await ok(api('post', 'field/submissions', 'exec').send({ ...body, phone: phone.p1 }), 201);
    expect(dup).toMatchObject({ status: 'DUPLICATE', duplicateReason: 'Already has a Talent profile' });
    expect(await ok(api('get', 'me/field-invites', 'p2'))).toEqual([]);
    const inv = await ok(api('get', 'me/field-invites', 'newpro'));
    expect(inv[0]).toMatchObject({ kind: 'PROFESSIONAL', executiveName: 'Demo Executive' });
    await api('post', `me/field-invites/${inv[0].id}/confirm`, 'newpro').send({ consent: false }).expect(400);
    await api('post', `me/field-invites/${inv[0].id}/confirm`, 'p2').send({ consent: true }).expect(404);
    const c = await ok(api('post', `me/field-invites/${inv[0].id}/confirm`, 'newpro').send({ consent: true }));
    expect(c).toMatchObject({ kind: 'PROFESSIONAL', prefill: { fullName: 'Field Demo' } });
    expect(await prisma.talentProfessional.count({ where: { userId: uid.newpro } })).toBe(0); // they still register themselves
    await ok(api('put', 'me', 'newpro').send(profile('Field Demo')));
    const biz = await ok(api('post', 'field/submissions', 'exec').send({ kind: 'EMPLOYER', phone: phone.newbiz, displayName: `Field Salon ${run}`, contactName: 'Owner', city, addressLine: '9 Market Road', type: 'SALON', need: 'Two barbers for weekends' }), 201);
    const bi = (await ok(api('get', 'me/field-invites', 'newbiz')))[0].id;
    const bc = await ok(api('post', `me/field-invites/${bi}/confirm`, 'newbiz').send({ consent: true }));
    expect((await prisma.talentEmployer.findUniqueOrThrow({ where: { id: bc.employerId } })).status).toBe('PENDING');
    void biz;
    const declined = await ok(api('post', 'field/submissions', 'exec2').send({ ...body, phone: phone.p2.replace('+9194', '+9193'), fullName: 'Will Decline' }), 201);
    expect(declined.status).toBe('PENDING_CONSENT');
    const perf = await ok(api('get', 'admin/trust/field', 'support'));
    const me = perf.find((x: { name: string }) => x.name === 'Demo Executive');
    expect(me).toMatchObject({ submitted: 3, confirmed: 2, duplicates: 1 });
    await api('get', 'admin/trust/field', 'officer').expect(403);
    expect((await ok(api('get', 'field/submissions', 'exec2'))).map((x: { name: string }) => x.name)).not.toContain('Field Demo');
  });

  it('keeps fees off until enabled, then bills offline, once, with an audit trail', async () => {
    await api('post', `employers/${emp}/subscription`, 'boss').expect(409);
    await api('post', 'admin/trust/invoices/accrue', 'finance').expect(409);
    const cfg = await ok(api('get', 'admin/trust/fees', 'viewer'));
    expect(cfg).toMatchObject({ enabled: false, featuredPaise: 19_900, placementPaise: 99_900 });
    await api('put', 'admin/trust/fees', 'finance').send({ ...cfg, enabled: true }).expect(403);
    await ok(api('put', 'admin/trust/fees', 'admin').send({ ...cfg, enabled: true, freePostsPerMonth: 50 }));
    await api('post', `employers/${emp}/subscription`, 'boss').expect(409); // flag still off
    process.env.TALENT_RECRUITMENT_MONETIZATION_ENABLED = 'true';
    const acc = await ok(api('post', 'admin/trust/invoices/accrue', 'finance'));
    expect(acc.created).toBeGreaterThanOrEqual(2); // the two confirmed hires
    expect((await ok(api('post', 'admin/trust/invoices/accrue', 'finance'))).created).toBe(0); // never twice
    await api('post', 'admin/trust/invoices/accrue', 'support').expect(403);
    const mine = await ok(api('get', `employers/${emp}/invoices`, 'boss'));
    expect(mine.invoices).toEqual([]); // drafts stay internal
    const list = await ok(api('get', 'admin/trust/invoices?status=DRAFT', 'finance'));
    const inv = list.items.find((i: { employerId: string; source: string }) => i.employerId === emp && i.source === 'PLACEMENT');
    expect(inv.totalPaise).toBe(99_900);
    await ok(api('post', `admin/trust/invoices/${inv.id}/adjust`, 'finance').send({ discountPaise: 9_900, reason: 'Launch discount' }));
    await ok(api('post', `admin/trust/invoices/${inv.id}/issue`, 'finance').send({ dueInDays: 10 }));
    await api('post', `admin/trust/invoices/${inv.id}/payments`, 'finance').send({ amountPaise: 100_000, method: 'UPI_DIRECT', receivedOn: day(0) }).expect(422);
    const part = await ok(api('post', `admin/trust/invoices/${inv.id}/payments`, 'finance').send({ amountPaise: 40_000, method: 'UPI_DIRECT', reference: 'UTR-DEMO', receivedOn: day(0) }), 201);
    expect(part).toMatchObject({ status: 'PARTIALLY_PAID', balancePaise: 50_000 });
    await api('post', `admin/trust/invoices/${inv.id}/void`, 'finance').send({ reason: 'has payments' }).expect(409);
    const paid = await ok(api('post', `admin/trust/invoices/${inv.id}/payments`, 'finance').send({ amountPaise: 50_000, method: 'CASH', receivedOn: day(0) }), 201);
    expect(paid.status).toBe('PAID');
    expect((await ok(api('get', `employers/${emp}/invoices`, 'boss'))).invoices[0]).toMatchObject({ number: expect.stringMatching(/^FQT-\d{6}$/), status: 'PAID' });
    await api('get', `employers/${emp}/invoices`, 'riv').expect(404);
    // Featured: only after it is paid or waived, and labelled.
    const live = (await prisma.talentVacancy.findFirstOrThrow({ where: { employerId: emp, status: 'ACTIVE' } })).id;
    const f = await ok(api('post', `employers/${emp}/featured`, 'boss').send({ vacancyId: live }), 201);
    expect((await ok(api('get', `public/jobs/${live}`))).featured).toBe(false);
    await ok(api('post', `admin/trust/invoices/${f.id}/adjust`, 'finance').send({ discountPaise: 0, waive: true, reason: 'First feature free' }));
    expect((await ok(api('get', `public/jobs/${live}`))).featured).toBe(true);
    // Posting limit applies only while fees are on.
    await ok(api('put', 'admin/trust/fees', 'admin').send({ ...cfg, enabled: true, freePostsPerMonth: 0 }));
    const v = await ok(api('post', `employers/${emp}/vacancies`, 'boss').send({ title: `Limit ${run}`, profession: 'barber', jobType: 'FULL_TIME', city, salaryMinPaise: 2_000_000, description: 'Demo vacancy to test the monthly posting limit.', workingHours: '10 to 7', workingDays: 'Tue to Sun', applyBy: day(20) }), 201);
    await api('post', `employers/${emp}/vacancies/${v.id}/action`, 'boss').send({ action: 'PUBLISH' }).expect(409);
    delete process.env.TALENT_RECRUITMENT_MONETIZATION_ENABLED;
    await ok(api('post', `employers/${emp}/vacancies/${v.id}/action`, 'boss').send({ action: 'PUBLISH' }));
    await ok(api('put', 'admin/trust/fees', 'admin').send(cfg));
    const audit = await ok(api('get', `admin/trust/audit?entityType=INVOICE&entityId=${inv.id}`, 'viewer'));
    expect(audit.items.map((x: { action: string }) => x.action)).toEqual(expect.arrayContaining(['CREATED', 'DISCOUNTED', 'ISSUED', 'PAYMENT_RECORDED']));
  });

  it('reports analytics from real rows only, exports safely, and bulk decides', async () => {
    const a = await ok(api('get', `admin/trust/analytics?from=${day(-1)}&to=${day(0)}`, 'viewer'));
    expect(a.counts.placements).toBeGreaterThanOrEqual(2);
    expect(a.wages.every((w: { samples: number }) => w.samples >= 5)).toBe(true);
    await api('get', `admin/trust/analytics?from=${day(0)}&to=${day(-5)}`, 'viewer').expect(422);
    const e = await ok(api('get', `employers/${emp}/analytics`, 'boss'));
    expect(e.counts.placements).toBe(2);
    expect(e.feesCollectedPaise).toBe(0); // FastQue's revenue is never shown to an employer
    await api('get', `employers/${emp}/analytics`, 'riv').expect(404);
    await api('get', 'admin/trust/export/professionals', 'viewer').expect(403);
    await prisma.talentProfessional.update({ where: { id: pid.p1 }, data: { fullName: '=HYPERLINK("x")' } });
    const csv = await api('get', 'admin/trust/export/professionals', 'finance').expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).not.toContain(phone.p1);
    expect(csv.text).toContain(`"'=HYPERLINK(""x"")"`);
    await api('get', 'admin/trust/export/passwords', 'finance').expect(422);
    const pending = await ok(api('post', 'employers', 'riv').send({ type: 'SPA', displayName: `Bulk ${run}`, contactName: 'Demo', contactPhone: '+919800000001', city, addressLine: '3 Demo Road', authorized: true }), 201);
    const bulk = await ok(api('post', 'admin/trust/bulk/employers', 'admin').send({ ids: [pending.id, randomUUID()], status: 'APPROVED', note: 'Bulk demo check' }));
    expect(bulk).toMatchObject({ done: 1 });
    await api('post', 'admin/trust/bulk/employers', 'viewer').send({ ids: [pending.id], status: 'APPROVED', note: 'not allowed' }).expect(403);
    void at;
  });
});
