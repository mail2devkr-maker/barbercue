import { randomUUID } from 'crypto';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import sharp from 'sharp';
import type { App } from 'supertest/types';
import { Role, SessionAudience, UserStatus } from '@barbercue/shared';

const FLAGS = ['FASTQUE_TALENT_ENABLED', 'TALENT_JOB_SEARCH_ENABLED', 'TALENT_EMPLOYER_HIRING_ENABLED', 'TALENT_PUBLIC_PROFILES_ENABLED'];
for (const f of FLAGS) process.env[f] = 'true';
process.env.JWT_ACCESS_SECRET ??= 'talent-e2e-only-jwt-secret-not-production';
process.env.TOTP_ENCRYPTION_KEY ??= 'talent-e2e-only-encryption-secret-not-production';
process.env.PRIVATE_STORAGE_DIR = mkdtempSync(join(tmpdir(), 'talent-e2e-'));

import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { TokenService } from '../src/auth/services/token.service';

let disposable = false;
try {
  const u = new URL(process.env.DATABASE_URL ?? '');
  disposable = ['127.0.0.1', 'localhost'].includes(u.hostname) && u.pathname === '/talent_ci';
} catch {
  disposable = false;
}
const maybe = disposable ? describe : describe.skip;
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** FastQue Talent Phase 1 against the real AppModule. Runs only on a loopback database named talent_ci. */
maybe('FastQue Talent phase 1 (real AppModule, disposable PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let tokens: TokenService;
  const run = randomUUID().slice(0, 8);
  const city = `Testpur ${run}`;
  const t: Record<string, string> = {};
  const uid: Record<string, string> = {};
  let salonId: string;
  let emp: string;
  let jobId: string;

  const api = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, who?: string) => {
    const r = request(app.getHttpServer())[method](`/api/v1/talent/${path}`);
    return who ? r.set('Authorization', `Bearer ${t[who]}`) : r;
  };
  async function user(label: string, roles: Role[], audience: SessionAudience, sid?: string) {
    const u = await prisma.user.create({
      data: { phone: `+9197${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, phoneVerifiedAt: new Date(), status: UserStatus.ACTIVE, email: `talent-${run}-${label}@example.test`, roles: { create: roles.map((role) => ({ role, salonId: sid })) } },
    });
    uid[label] = u.id;
    t[label] = tokens.signAccessToken(u.id, roles, audience);
  }
  const profile = (over: object = {}) => ({
    fullName: 'Asha Demo', dateOfBirth: '1998-04-12', city, category: 'womens-hairstylist', experienceMonths: 48, employmentStatus: 'EMPLOYED',
    availability: ['PERMANENT'], languages: ['Hindi'], expectedSalaryPaise: 2_500_000, email: 'asha-private@example.test', consent: true, ...over,
  });
  const job = (over: object = {}) => ({
    title: `Hairstylist ${run}`, profession: 'womens-hairstylist', jobType: 'FULL_TIME', city, salaryMinPaise: 2_000_000, salaryMaxPaise: 3_000_000,
    commissionText: '10% on colour services', skills: ['Haircut', 'Keratin'], description: 'Demo vacancy for an experienced hairstylist in a busy unisex salon.',
    workingHours: '10 AM to 7 PM', workingDays: 'Tuesday to Sunday', weeklyLeave: 'Monday', accommodation: true, applyBy: inDays(20), ...over,
  });
  const business = (over: object = {}) => ({ type: 'BRIDAL', displayName: `Bridal ${run}`, contactName: 'Demo Owner', contactPhone: '+919800000000', city, addressLine: '12 Demo Road', authorized: true, ...over });
  const png = (c = 10) => sharp({ create: { width: 900, height: 700, channels: 3, background: { r: c, g: 60, b: 90 } } }).withExif({ IFD0: { Copyright: 'secret-exif' } }).jpeg().toBuffer();

  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = m.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    // Rate limits are per IP; every test request shares one.
    jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
    await app.init();
    prisma = app.get(PrismaService);
    tokens = app.get(TokenService);
    await user('pro', [Role.CUSTOMER], SessionAudience.CUSTOMER);
    await user('pro2', [Role.CUSTOMER], SessionAudience.CUSTOMER);
    await user('owner', [Role.SALON_OWNER], SessionAudience.STAFF);
    await user('stranger', [Role.SALON_OWNER], SessionAudience.STAFF);
    await user('indie', [Role.CUSTOMER], SessionAudience.CUSTOMER);
    await user('admin', [Role.PLATFORM_ADMIN], SessionAudience.ADMIN);
    await user('viewer', [Role.PLATFORM_VIEWER], SessionAudience.ADMIN);
    const c = await prisma.city.create({ data: { name: city, slug: `testpur-${run}`, countryCode: 'IN', state: 'Demo', country: 'India' } });
    salonId = (await prisma.salon.create({ data: { ownerUserId: uid.owner, name: `Salon ${run}`, slug: `salon-${run}`, cityId: c.id, addressLine: 'Demo address', status: 'ACTIVE', lat: 28.61, lng: 77.2, phone: '+919811111111' } })).id;
    await user('staff', [Role.SALON_STAFF], SessionAudience.STAFF);
    await prisma.salonStaff.create({ data: { salonId, userId: uid.staff, displayName: 'Staff Demo', roleInSalon: 'BARBER' } });
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
  });

  it('registers professionals once, adults only, private by default', async () => {
    await api('get', 'me').expect(401);
    await api('get', 'me', 'pro').expect(404);
    await api('put', 'me', 'pro').send(profile({ dateOfBirth: inDays(-17 * 365) })).expect(400);
    await api('put', 'me', 'pro').send(profile({ consent: false })).expect(400);
    const p = await api('put', 'me', 'pro').send(profile()).expect(200);
    expect(p.body).toMatchObject({ visibility: 'PRIVATE', phoneVerified: true, visibleToCurrentEmployer: false });
    const race = await Promise.all([api('put', 'me', 'pro2').send(profile({ fullName: 'Ravi Demo' })), api('put', 'me', 'pro2').send(profile({ fullName: 'Ravi Demo' }))]);
    expect(race.some((r) => r.status === 200)).toBe(true);
    expect(await prisma.talentProfessional.count({ where: { userId: uid.pro2 } })).toBe(1);
    await api('put', 'me', 'staff').send(profile({ fullName: 'Staff Demo' })).expect(200);
    expect(await prisma.talentConsent.count({ where: { professional: { userId: uid.pro }, kind: 'PROFILE_STORAGE', granted: true } })).toBe(1);
  });

  it('updates skills, availability, history and references', async () => {
    await api('put', 'me/availability', 'pro').send({ availability: ['NOT_LOOKING', 'DAILY'] }).expect(400);
    await api('put', 'me/availability', 'pro').send({ availability: ['PERMANENT', 'WEEKEND'] }).expect(200);
    await api('put', 'me/skills', 'pro').send({ skills: ['Keratin', 'keratin', 'Bridal hair'] }).expect(200);
    await prisma.talentSkill.updateMany({ where: { nameKey: 'keratin', professional: { userId: uid.pro } }, data: { verifiedAt: new Date() } });
    const s = await api('put', 'me/skills', 'pro').send({ skills: ['Keratin', 'Haircut'] }).expect(200);
    expect(s.body.skills).toEqual([{ name: 'Haircut', verified: false }, { name: 'keratin', verified: true }].map((x) => expect.objectContaining({ verified: x.verified })));
    const h = await api('post', 'me/history', 'pro').send({ employerName: 'Old Salon', title: 'Stylist', fromMonth: '2020-01', toMonth: '2022-03', isPublic: true }).expect(201);
    await api('delete', `me/history/${h.body.history[0].id}`, 'pro2').expect(200);
    expect((await api('get', 'me', 'pro')).body.history).toHaveLength(1);
    await api('post', 'me/references', 'pro').send({ name: 'Ref', relationship: 'Manager', phone: '+919822222222', consented: false }).expect(400);
    await api('post', 'me/references', 'pro').send({ name: 'Ref', relationship: 'Manager', phone: '+919822222222', consented: true }).expect(201);
  });

  let work: string;
  let cert: string;
  it('checks uploads by content, strips EXIF and keeps certificates private', async () => {
    const up = (who: string, buf: Buffer, name: string, fields: Record<string, string>) => {
      const r = api('post', 'me/files', who);
      for (const [k, v] of Object.entries(fields)) r.field(k, v);
      return r.attach('file', buf, name);
    };
    await up('pro', Buffer.from('<svg onload=alert(1)></svg>            '), 'x.jpg', { kind: 'WORK' }).expect(422);
    await up('pro', await png(), 'w.jpg', { kind: 'WORK', isPublic: 'true' }).expect(422); // no consent of the person shown
    const w = await up('pro', await png(), 'w.jpg', { kind: 'WORK', isPublic: 'true', customerConsent: 'true', caption: 'Bridal bun' }).expect(201);
    work = w.body.files.find((f: { kind: string }) => f.kind === 'WORK').id;
    await up('pro', await png(), 'w.jpg', { kind: 'WORK', isPublic: 'true', customerConsent: 'true' }).expect(409);
    const c = await up('pro', Buffer.from('%PDF-1.4 demo certificate'), 'c.pdf', { kind: 'CERTIFICATE', isPublic: 'true', customerConsent: 'true', caption: 'Diploma' }).expect(201);
    const cf = c.body.files.find((f: { kind: string }) => f.kind === 'CERTIFICATE');
    cert = cf.id;
    expect(cf.isPublic).toBe(false);
    await up('pro', await png(99), 'p.jpg', { kind: 'PHOTO' }).expect(201);
    const mine = await api('get', `files/${work}`, 'pro').expect(200);
    expect(mine.headers['content-type']).toContain('image/webp');
    expect(Buffer.from(mine.body).includes('secret-exif')).toBe(false);
    await api('get', `files/${work}`, 'pro2').expect(404);
    await api('get', `public/files/${work}`).expect(404); // profile is private
    expect(JSON.stringify(w.body)).not.toContain('storageKey');
  });

  it('publishes a profile only on explicit consent and never leaks private fields', async () => {
    const privacy = { visibility: 'PUBLIC', showRates: false, showHistory: true, featuredOptIn: true, visibleToCurrentEmployer: false };
    await api('put', 'me/privacy', 'pro').send(privacy).expect(422);
    const p = await api('put', 'me/privacy', 'pro').send({ ...privacy, publicConsent: true }).expect(200);
    const pub = await api('get', `public/professionals/${p.body.slug}`).expect(200);
    const raw = JSON.stringify(pub.body);
    const me = await prisma.user.findUniqueOrThrow({ where: { id: uid.pro } });
    for (const secret of [me.phone!, 'asha-private', '1998-04-12', '+919822222222', 'storageKey', cert]) expect(raw).not.toContain(secret);
    expect(pub.body).toMatchObject({ expectedSalaryPaise: null, certificates: ['Diploma'] });
    expect(pub.body.history).toHaveLength(1);
    await api('get', `public/files/${work}`).expect(200);
    await api('get', `public/files/${cert}`).expect(404);
    const l = await api('get', 'public/landing').expect(200);
    expect(l.body.featuredProfessionals.map((x: { id: string }) => x.id)).toContain(p.body.id);
    await expect(prisma.talentFile.update({ where: { id: cert }, data: { isPublic: true } })).rejects.toThrow();
    await api('put', 'me/privacy', 'pro').send({ ...privacy, visibility: 'EMPLOYERS' }).expect(200);
    await api('get', `public/professionals/${p.body.slug}`).expect(404);
    await api('get', `public/files/${work}`).expect(404);
  });

  it('lets only the current owner hire for a salon, reusing its details', async () => {
    await api('post', `employers/salon/${salonId}`, 'stranger').expect(404);
    await api('post', `employers/salon/${salonId}`, 'pro').expect(403);
    const two = await Promise.all([api('post', `employers/salon/${salonId}`, 'owner'), api('post', `employers/salon/${salonId}`, 'owner')]);
    expect(two.map((r) => r.status)).toEqual([200, 200]);
    expect(two[0].body.id).toBe(two[1].body.id);
    emp = two[0].body.id;
    expect(two[0].body).toMatchObject({ status: 'APPROVED', verified: false, salonId });
    await api('get', `employers/${emp}`, 'stranger').expect(404);
  });

  it('holds independent employers for review', async () => {
    const e = await api('post', 'employers', 'indie').send(business()).expect(201);
    expect(e.body.status).toBe('PENDING');
    await api('post', 'employers', 'indie').send(business()).expect(409);
    const v = await api('post', `employers/${e.body.id}/vacancies`, 'indie').send(job({ title: `Indie ${run}` })).expect(201);
    await api('post', `employers/${e.body.id}/vacancies/${v.body.id}/action`, 'indie').send({ action: 'PUBLISH' }).expect(409);
    await api('get', `employers/${e.body.id}/professionals`, 'indie').expect(409);
    const review = { status: 'APPROVED', note: 'Documents checked in demo' };
    await api('post', `admin/employers/${e.body.id}/review`, 'viewer').send(review).expect(403);
    await api('post', `admin/employers/${e.body.id}/review`, 'indie').send(review).expect(403);
    await api('post', `admin/employers/${e.body.id}/review`, 'admin').send(review).expect(200);
    const live = await api('post', `employers/${e.body.id}/vacancies/${v.body.id}/action`, 'indie').send({ action: 'PUBLISH' }).expect(200);
    expect(live.body.status).toBe('ACTIVE');
    // Changing the identity sends the employer back to review, and its jobs leave the public list.
    await api('put', `employers/${e.body.id}`, 'indie').send(business({ displayName: `Renamed ${run}` })).expect(200);
    await api('get', `public/jobs/${v.body.id}`).expect(404);
  });

  it('creates, screens, publishes, edits, pauses, duplicates and reopens vacancies', async () => {
    const base = `employers/${emp}/vacancies`;
    await api('post', base, 'stranger').send(job()).expect(404);
    await api('post', base, 'owner').send(job({ description: 'Female only. Pay registration fee before joining the salon.' })).expect(422);
    await api('post', base, 'owner').send(job({ salaryMaxPaise: 100 })).expect(400);
    const v = await api('post', base, 'owner').send(job()).expect(201);
    jobId = v.body.id;
    expect(v.body.status).toBe('DRAFT');
    await api('get', `public/jobs/${jobId}`).expect(404);
    expect((await api('post', `${base}/${jobId}/action`, 'owner').send({ action: 'PUBLISH' }).expect(200)).body.status).toBe('ACTIVE');
    const flagged = await api('put', `${base}/${jobId}`, 'owner').send(job({ description: 'Demo vacancy for a stylist. Call 98765 43210 for any questions.' })).expect(200);
    expect(flagged.body.status).toBe('PENDING_REVIEW');
    await api('get', `public/jobs/${jobId}`).expect(404);
    await api('post', `admin/vacancies/${jobId}/review`, 'admin').send({ status: 'ACTIVE', note: 'Reviewed in demo' }).expect(200);
    await api('put', `${base}/${jobId}`, 'owner').send(job()).expect(200);
    await api('post', `${base}/${jobId}/action`, 'owner').send({ action: 'PAUSE' }).expect(200);
    await api('get', `public/jobs/${jobId}`).expect(404);
    await api('post', `${base}/${jobId}/action`, 'owner').send({ action: 'REOPEN' }).expect(200);
    const d = await api('post', `${base}/${jobId}/duplicate`, 'owner').expect(201);
    expect(d.body).toMatchObject({ status: 'DRAFT', urgent: false });
    const late = await api('post', base, 'owner').send(job({ applyBy: inDays(-2) })).expect(201);
    await api('post', `${base}/${late.body.id}/action`, 'owner').send({ action: 'PUBLISH' }).expect(409);
  });

  it('finds jobs by filters and distance, anonymously and without contact details', async () => {
    const find = async (q: string) => (await api('get', `public/jobs?city=${encodeURIComponent(city)}&${q}`).expect(200)).body.items.map((x: { id: string }) => x.id);
    expect(await find('')).toEqual([jobId]);
    for (const hit of ['q=hairstylist', 'skill=keratin', 'accommodation=true', 'minPaise=2500000', 'jobType=FULL_TIME', 'lat=28.6&lng=77.2&km=10', 'postedDays=1']) expect(await find(hit)).toEqual([jobId]);
    for (const miss of ['food=true', 'minPaise=9000000', 'verified=true', 'lat=19.07&lng=72.87&km=10', 'profession=barber', "q=' OR 1=1 --"]) expect(await find(miss)).toEqual([]);
    expect(JSON.stringify((await api('get', `public/jobs/${jobId}`)).body)).not.toContain('+9198');
    await api('get', 'public/jobs?page=0').expect(400);
  });

  let appId: string;
  it('applies exactly once under concurrency, withdraws and re-applies', async () => {
    const r = await Promise.all([1, 2, 3].map(() => api('post', `jobs/${jobId}/apply`, 'pro').send({ note: 'Hello' })));
    expect(r.map((x) => x.status).sort()).toEqual([201, 409, 409]);
    await api('post', `jobs/${jobId}/apply`, 'owner').send({}).expect(404); // no profile
    appId = (await api('get', 'me/applications', 'pro')).body[0].id;
    await api('post', `me/applications/${appId}/withdraw`, 'pro2').expect(404);
    await api('post', `me/applications/${appId}/withdraw`, 'pro').expect(200);
    expect((await api('get', `employers/${emp}/applications`, 'owner')).body.total).toBe(0);
    await api('post', `jobs/${jobId}/apply`, 'pro').send({ sharePhone: false }).expect(201);
    await api('post', `me/applications/${appId}/request-interview`, 'pro').expect(200);
    expect(await prisma.talentApplication.count({ where: { vacancyId: jobId, professional: { userId: uid.pro } } })).toBe(1);
  });

  it('shows employers only their own candidates and only shared phone numbers', async () => {
    await api('get', `employers/${emp}/applications`, 'indie').expect(404);
    const list = await api('get', `employers/${emp}/applications`, 'owner').expect(200);
    expect(list.body.items[0]).toMatchObject({ phone: null, stage: 'APPLIED' });
    expect(JSON.stringify(list.body)).not.toContain('asha-private');
    await api('get', `files/${work}`, 'owner').expect(200); // applicant's published work
    await api('get', `files/${cert}`, 'owner').expect(404);
    await api('post', `jobs/${jobId}/apply`, 'pro2').send({ sharePhone: true }).expect(201);
    const phones = (await api('get', `employers/${emp}/applications`, 'owner')).body.items.map((x: { phone: string | null }) => x.phone);
    expect(phones.filter(Boolean)).toHaveLength(1);
  });

  it('moves stages by rule, hides employer remarks and notifies once', async () => {
    const stage = (s: string, who = 'owner', e = emp) => api('post', `employers/${e}/applications/${appId}/stage`, who).send({ stage: s, reason: 'internal remark' });
    await stage('PLACEMENT_CONFIRMED').expect(409);
    await stage('WITHDRAWN').expect(409);
    await stage('SHORTLISTED', 'indie').expect(404);
    const both = await Promise.all([stage('SHORTLISTED'), stage('REJECTED')]);
    expect(both.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);
    if (both[1].status === 200) await stage('UNDER_REVIEW');
    await stage('SHORTLISTED');
    const mine = (await api('get', 'me/applications', 'pro')).body[0];
    expect(mine.stage).toBe('SHORTLISTED');
    expect(JSON.stringify(mine)).not.toContain('internal remark');
    expect(await prisma.notificationDelivery.count({ where: { dedupeKey: `talent.application.updated:${appId}:SHORTLISTED:${uid.pro}:IN_APP` } })).toBe(1);
    await expect(prisma.$executeRawUnsafe(`UPDATE talent_audit_events SET note='x' WHERE "entityId"='${appId}'`)).rejects.toThrow(/append-only/);
  });

  it('never exposes a salon employee to the current employer without consent', async () => {
    const privacy = { visibility: 'EMPLOYERS', showRates: true, showHistory: false, featuredOptIn: false, visibleToCurrentEmployer: false };
    await api('put', 'me/privacy', 'staff').send(privacy).expect(200);
    const names = async () => (await api('get', `employers/${emp}/professionals?city=${encodeURIComponent(city)}`, 'owner').expect(200)).body.items.map((x: { fullName: string }) => x.fullName);
    expect(await names()).not.toContain('Staff Demo');
    expect(await names()).toContain('Asha Demo');
    expect(await names()).not.toContain('Ravi Demo'); // PRIVATE
    await api('post', `jobs/${jobId}/apply`, 'staff').send({}).expect(409);
    await api('post', `jobs/${jobId}/apply`, 'staff').send({ confirmCurrentEmployer: true }).expect(201);
    await api('put', 'me/privacy', 'staff').send({ ...privacy, visibleToCurrentEmployer: true }).expect(200);
    expect(await names()).toContain('Staff Demo');
    await api('put', `me/blocks/${emp}`, 'pro').expect(200);
    expect(await names()).not.toContain('Asha Demo');
    const ids = (await api('get', `employers/${emp}/applications`, 'owner')).body.items.map((x: { id: string }) => x.id);
    expect(ids).not.toContain(appId);
    await api('get', `files/${work}`, 'owner').expect(404);
    await api('delete', `me/blocks/${emp}`, 'pro').expect(200);
    await api('put', 'me/availability', 'pro').send({ availability: ['NOT_LOOKING'] }).expect(200);
    expect(await names()).not.toContain('Asha Demo');
  });

  it('saves jobs, accepts one report per person and resolves it', async () => {
    await api('put', `me/saved/${jobId}`, 'pro').expect(200);
    expect((await api('get', 'me/saved', 'pro')).body).toHaveLength(1);
    const rep = { targetType: 'VACANCY', targetId: jobId, reason: 'MISLEADING_PAY' };
    await api('post', 'reports', 'pro').send(rep).expect(201);
    await api('post', 'reports', 'pro').send(rep).expect(409);
    await api('post', 'reports', 'pro').send({ ...rep, targetId: randomUUID() }).expect(404);
    const open = (await api('get', 'admin/reports?status=OPEN', 'viewer').expect(200)).body.items.find((x: { targetId: string }) => x.targetId === jobId);
    expect(JSON.stringify(open)).not.toContain(uid.pro);
    await api('post', `admin/reports/${open.id}/resolve`, 'admin').send({ status: 'DISMISSED', note: 'Checked in demo' }).expect(200);
    await api('get', 'admin/overview', 'pro').expect(403);
  });

  it('closing a job closes open applications', async () => {
    await api('post', `employers/${emp}/vacancies/${jobId}/action`, 'owner').send({ action: 'CLOSE' }).expect(200);
    expect((await api('get', 'me/applications', 'pro')).body[0].stage).toBe('POSITION_CLOSED');
    await api('post', `jobs/${jobId}/apply`, 'pro2').send({}).expect(404);
  });

  it('switches off cleanly while admins can still resolve', async () => {
    process.env.TALENT_EMPLOYER_HIRING_ENABLED = 'false';
    await api('post', `employers/${emp}/vacancies`, 'owner').send(job()).expect(404);
    await api('get', `employers/${emp}/applications`, 'owner').expect(200);
    process.env.TALENT_JOB_SEARCH_ENABLED = 'false';
    await api('get', 'public/jobs').expect(404);
    await api('get', 'me/applications', 'pro').expect(200);
    process.env.FASTQUE_TALENT_ENABLED = 'false';
    await api('get', 'public/landing').expect(404);
    await api('get', 'me', 'pro').expect(404);
    await api('get', 'admin/overview', 'admin').expect(200);
    await api('post', `admin/vacancies/${jobId}/review`, 'admin').send({ status: 'REJECTED', note: 'cannot apply to closed' }).expect(409);
    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    for (const f of FLAGS) process.env[f] = 'true';
  });

  it('follows salon ownership, suspends with a reason, exports and erases', async () => {
    await prisma.salon.update({ where: { id: salonId }, data: { ownerUserId: uid.stranger } });
    await api('get', `employers/${emp}`, 'owner').expect(404);
    await api('post', `employers/salon/${salonId}`, 'stranger').expect(200);
    const p2 = await prisma.talentProfessional.findUniqueOrThrow({ where: { userId: uid.pro2 } });
    await api('post', `admin/professionals/${p2.id}/review`, 'admin').send({ status: 'SUSPENDED', note: 'Demo restriction' }).expect(200);
    const s = await api('put', 'me/availability', 'pro2').send({ availability: ['DAILY'] }).expect(409);
    expect(s.body.error.message).toContain('Demo restriction');
    const ex = await api('get', 'me/export', 'pro').expect(200);
    expect(ex.body.applications).toHaveLength(1);
    await api('delete', 'me', 'pro').expect(200);
    await api('get', 'me', 'pro').expect(404);
    const gone = await prisma.talentProfessional.findUniqueOrThrow({ where: { userId: uid.pro }, include: { files: true, skills: true, references: true } });
    expect(gone).toMatchObject({ fullName: 'Deleted profile', email: null, files: [], skills: [], references: [] });
    const back = await api('put', 'me', 'pro').send(profile()).expect(200);
    expect(back.body).toMatchObject({ visibility: 'PRIVATE', files: [] });
  });
});
