import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AI_STUDIO_LIMITS, Role, SessionAudience, UserStatus, type AiStudioAdminDto, type AiStudioMediaDto, type AiStudioOverviewDto, type AiStudioProjectDto, type AiStudioRenderDto } from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { AiStudioWorkerService } from '../src/ai-studio/ai-studio-worker.service';
import { TokenService } from '../src/auth/services/token.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

process.env.JWT_ACCESS_SECRET ??= 'test-only-ai-studio-e2e-secret';
const LOCAL_DB = /@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL ?? '');
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const hasFfmpeg = (() => { try { execFileSync(FFMPEG, ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const maybe = LOCAL_DB && hasFfmpeg ? describe : describe.skip;

/** Real AppModule, JWT, role guards, private disk storage, PostgreSQL and FFmpeg. Loopback databases only. */
maybe('AI Marketing Studio (disposable PostgreSQL and FFmpeg e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let tokens: TokenService;
  let worker: AiStudioWorkerService;
  const run = randomUUID().slice(0, 8);
  const dir = mkdtempSync(join(tmpdir(), 'ai-studio-e2e-'));
  const shop = { id: '', token: '' };
  const other = { id: '', token: '' };
  let staff = ''; let customer = ''; let admin = '';
  let photo: Buffer; let clip: Buffer;

  const root = (salon: string, path = '') => `/api/v1/dashboard/salons/${salon}/ai-studio${path && `/${path}`}`;
  const call = (method: 'get' | 'post' | 'patch' | 'delete' | 'put', path: string, token: string | null, body?: object) => {
    const r = request(app.getHttpServer())[method](path);
    if (token) r.set('Authorization', `Bearer ${token}`);
    return body ? r.send(body) : r;
  };
  const mine = (method: 'get' | 'post' | 'patch' | 'delete', path = '', body?: object) => call(method, root(shop.id, path), shop.token, body);
  const project = async (settings: object = {}) => (await mine('post', 'projects', { title: 'Test', settings }).expect(201)).body as AiStudioProjectDto;
  const load = async (id: string) => (await mine('get', `projects/${id}`).expect(200)).body as AiStudioProjectDto;
  const chunk = (p: string, m: string, offset: number, bytes: Buffer, token = shop.token, salon = shop.id) =>
    request(app.getHttpServer()).put(`${root(salon, `projects/${p}/media/${m}/chunk`)}?offset=${offset}`).set('Authorization', `Bearer ${token}`).set('Content-Type', 'application/octet-stream').send(bytes);
  const begin = async (p: string, kind: 'PHOTO' | 'VIDEO', bytes: Buffer, role = 'NONE') =>
    (await mine('post', `projects/${p}/media`, { kind, name: kind === 'PHOTO' ? 'a.jpg' : 'a.mp4', sizeBytes: bytes.length, role }).expect(201)).body as AiStudioMediaDto;
  const upload = async (p: string, kind: 'PHOTO' | 'VIDEO', bytes: Buffer, role = 'NONE') => {
    const m = await begin(p, kind, bytes, role);
    for (let at = 0; at < bytes.length; at += AI_STUDIO_LIMITS.chunkBytes) await chunk(p, m.id, at, bytes.subarray(at, at + AI_STUDIO_LIMITS.chunkBytes)).expect(200);
    await mine('post', `projects/${p}/media/${m.id}/complete`).expect(200);
    return m.id;
  };
  const until = async (id: string, ok: (p: AiStudioProjectDto) => boolean, seconds = 60) => {
    for (let i = 0; i < seconds * 4; i++) {
      const p = await load(id);
      if (ok(p)) return p;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`Not reached: ${JSON.stringify(await load(id))}`);
  };
  const settled = (id: string) => until(id, (p) => p.media.every((m) => ['READY', 'FAILED'].includes(m.status)));
  const render = (id: string, requestKey: string = randomUUID()) => mine('post', `projects/${id}/renders`, { requestKey, consent: true });
  const admins = (method: 'get' | 'patch' | 'post', body?: object, path = '') => call(method, `/api/v1/admin/ai-studio${path}`, admin, body);
  const stored = () => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length;

  beforeAll(async () => {
    process.env.PRIVATE_STORAGE_DIR = dir;
    delete process.env.LOCAL_STORAGE_DIR;
    process.env.WEB_BASE_URL ??= 'https://fastque.example.test';
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    prisma = app.get(PrismaService); tokens = app.get(TokenService); worker = app.get(AiStudioWorkerService);
    const city = await prisma.city.findFirstOrThrow({});
    const user = async (name: string, role: Role, audience: SessionAudience, salonId: string | null = null) => {
      const row = await prisma.user.create({ data: { email: `${name}-${run}@example.test`, status: UserStatus.ACTIVE, emailVerifiedAt: new Date() } });
      if (role !== Role.SALON_OWNER) await prisma.userRole.create({ data: { userId: row.id, role, salonId } });
      return { id: row.id, token: tokens.signAccessToken(row.id, [role], audience) };
    };
    for (const [target, name] of [[shop, 'studio-shop'], [other, 'studio-other']] as const) {
      const owner = await user(name, Role.SALON_OWNER, SessionAudience.STAFF);
      const salon = await prisma.salon.create({ data: { ownerUserId: owner.id, name: `${name} ${run}`, slug: `${name}-${run}`, cityId: city.id, addressLine: 'Test address' } });
      await prisma.userRole.create({ data: { userId: owner.id, role: Role.SALON_OWNER, salonId: salon.id } });
      target.id = salon.id; target.token = owner.token;
    }
    staff = (await user('studio-staff', Role.SALON_STAFF, SessionAudience.STAFF, shop.id)).token;
    customer = (await user('studio-customer', Role.CUSTOMER, SessionAudience.CUSTOMER)).token;
    admin = (await user('studio-admin', Role.PLATFORM_ADMIN, SessionAudience.ADMIN)).token;
    // Noise is sharp and never looks like a copy of another picture.
    photo = await sharp(randomBytes(300 * 400 * 3), { raw: { width: 300, height: 400, channels: 3 } }).resize(900, 1200).jpeg({ quality: 80 }).toBuffer();
    const file = join(dir, 'source.mp4');
    execFileSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=720x1280:r=30:d=5', '-f', 'lavfi', '-i', 'sine=440:d=5', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '4M', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-y', file]);
    clip = readFileSync(file); rmSync(file);
    await admins('patch', { rollout: 'PILOT', pilotSalonIds: [shop.id, other.id], freeMonthlyCredits: 10, maxDailyRendersPerSalon: 20, disabledTemplateIds: [] }).expect(200);
  }, 120_000);

  afterAll(async () => {
    await prisma?.aiStudioSetting.deleteMany({});
    await app?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('is closed until an admin opens it, and only for the shops chosen', async () => {
    await admins('patch', { pilotSalonIds: [other.id] }).expect(200);
    expect((await mine('get').expect(200)).body).toMatchObject({ enabled: false, templates: [] });
    expect((await mine('post', 'projects', {}).expect(403)).body).toMatchObject({ error: { code: 'AI_STUDIO_OFF' } });
    await admins('patch', { pilotSalonIds: [shop.id, other.id] }).expect(200);
    const o = (await mine('get').expect(200)).body as AiStudioOverviewDto;
    expect(o).toMatchObject({ enabled: true, ready: true, credits: { freeLeft: 10 } });
    expect(o.templates.length).toBeGreaterThanOrEqual(20);
    expect(await prisma.auditLog.count({ where: { action: 'AI_STUDIO_SETTINGS_CHANGED' } })).toBeGreaterThan(1);
  });

  it('keeps every shop, role and visitor apart', async () => {
    const p = await project();
    for (const [token, status] of [[null, 401], [customer, 403], [staff, 403], [other.token, 403]] as const) {
      await call('get', root(shop.id), token).expect(status);
      await call('get', root(shop.id, `projects/${p.id}`), token).expect(status);
      await call('get', '/api/v1/admin/ai-studio', token).expect(status);
    }
    await call('get', '/api/v1/admin/ai-studio', shop.token).expect(403);
    // The other owner's own shop with this shop's project id.
    for (const [method, path, body] of [
      ['get', `projects/${p.id}`], ['patch', `projects/${p.id}`, { title: 'x' }], ['delete', `projects/${p.id}`], ['post', `projects/${p.id}/duplicate`], ['post', `projects/${p.id}/captions`, {}],
      ['post', `projects/${p.id}/media`, { kind: 'PHOTO', name: 'a', sizeBytes: 5 }], ['post', `projects/${p.id}/renders`, { requestKey: randomUUID(), consent: true }],
    ] as const) await call(method, root(other.id, path), other.token, body).expect(404);
    const m = await begin(p.id, 'PHOTO', photo);
    await chunk(p.id, m.id, 0, photo, other.token, other.id).expect(404);
    expect((await load(p.id)).title).toBe('Test');
  });

  it('continues an interrupted upload, ignores a repeated piece, and refuses a wrong one', async () => {
    const p = await project();
    const m = await begin(p.id, 'VIDEO', clip);
    const size = AI_STUDIO_LIMITS.chunkBytes;
    expect(clip.length).toBeGreaterThan(size);
    await mine('post', `projects/${p.id}/media/${m.id}/complete`).expect(409);
    expect((await chunk(p.id, m.id, 0, clip.subarray(0, size)).expect(200)).body).toEqual({ receivedBytes: size });
    expect((await chunk(p.id, m.id, 0, clip.subarray(0, size)).expect(200)).body).toEqual({ receivedBytes: size });
    await chunk(p.id, m.id, size, Buffer.alloc(10)).expect(400);
    // The app was closed: the project says how far it got.
    let at = (await load(p.id)).media[0].receivedBytes;
    expect(at).toBe(size);
    for (; at < clip.length; at += size) await chunk(p.id, m.id, at, clip.subarray(at, at + size)).expect(200);
    await mine('post', `projects/${p.id}/media/${m.id}/complete`).expect(200);
    const [done] = (await settled(p.id)).media;
    expect(done).toMatchObject({ status: 'READY', width: 720, height: 1280, errorMessage: null });
    expect(done.durationMs).toBeGreaterThan(4800);
    await request(app.getHttpServer()).get(`/api/v1/${done.thumbUrl}`).expect(200).expect('Content-Type', 'image/jpeg');
  }, 60_000);

  it('refuses files that are too big, too many, or not what they say', async () => {
    const p = await project();
    await mine('post', `projects/${p.id}/media`, { kind: 'PHOTO', name: 'x', sizeBytes: AI_STUDIO_LIMITS.maxPhotoBytes + 1 }).expect(413);
    const fake = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><image href="file:///etc/passwd"/></svg>');
    await upload(p.id, 'PHOTO', fake);
    await upload(p.id, 'VIDEO', Buffer.from('#EXTM3U\nfile:///etc/passwd'));
    const done = await settled(p.id);
    expect(done.media.map((m) => m.status)).toEqual(['FAILED', 'FAILED']);
    expect(done.media[0].errorMessage).toContain('JPG');
    expect((await render(p.id).expect(409)).body).toMatchObject({ error: { code: 'AI_STUDIO_NO_MEDIA' } });
    for (let i = 2; i < AI_STUDIO_LIMITS.maxMediaPerProject; i++) await begin(p.id, 'PHOTO', photo);
    await mine('post', `projects/${p.id}/media`, { kind: 'PHOTO', name: 'x', sizeBytes: 10 }).expect(409);
  }, 60_000);

  it('makes a real video from uploads, once per tap, with links that work and expire', async () => {
    const p = await project({ durationSec: 10, quality: '720p', title: 'New look', style: 'TRANSFORMATION' });
    await upload(p.id, 'PHOTO', photo, 'BEFORE');
    await upload(p.id, 'VIDEO', clip, 'AFTER');
    await settled(p.id);
    await mine('post', `projects/${p.id}/renders`, { requestKey: randomUUID() }).expect(400); // No consent.
    const key = randomUUID();
    const before = ((await mine('get').expect(200)).body as AiStudioOverviewDto).credits.freeLeft;
    const [a, b, c] = await Promise.all([render(p.id, key), render(p.id, key), render(p.id)]);
    expect(new Set([a, b, c].map((r) => (r.body as AiStudioRenderDto).id)).size).toBe(1);
    const done = await until(p.id, (x) => !['QUEUED', 'RUNNING'].includes(x.renders[0].status), 100);
    const r = done.renders[0];
    expect(r).toMatchObject({ status: 'SUCCEEDED', width: 720, height: 1280, durationMs: 10_000, progress: 100, errorMessage: null });
    expect(((await mine('get').expect(200)).body as AiStudioOverviewDto).credits.freeLeft).toBe(before - 1);
    expect((await render(p.id, key).expect(201)).body).toMatchObject({ id: r.id }); // Tapped again much later.

    const video = await request(app.getHttpServer()).get(`/api/v1/${r.videoUrl}`).buffer(true).parse((res, cb) => { const d: Buffer[] = []; res.on('data', (x: Buffer) => d.push(x)); res.on('end', () => cb(null, Buffer.concat(d))); }).expect(200);
    const file = join(dir, 'result.mp4');
    writeFileSync(file, video.body as Buffer);
    const report = (() => { try { execFileSync(FFMPEG, ['-hide_banner', '-i', file], { stdio: 'pipe' }); return ''; } catch (e) { return String((e as { stderr: Buffer }).stderr); } })();
    rmSync(file);
    expect(report).toMatch(/Duration: 00:00:10\.0/);
    expect(report).toMatch(/h264.*yuv420p.*720x1280.*30 fps/);
    expect(report).toMatch(/aac.*44100 Hz, stereo/);
    const part = await request(app.getHttpServer()).get(`/api/v1/${r.videoUrl}`).set('Range', 'bytes=0-1').expect(206);
    expect(part.headers['content-range']).toBe(`bytes 0-1/${r.sizeBytes! - 0 > 0 ? (video.body as Buffer).length : 0}`);
    await request(app.getHttpServer()).get(`/api/v1/${r.downloadUrl}`).expect(200).expect('Content-Disposition', /attachment; filename="fastque-reel-/);
    await request(app.getHttpServer()).get(`/api/v1/${r.videoUrl!.slice(0, -2)}`).expect(404);
    const note = await prisma.notification.count({ where: { type: 'owner.studio.ready' } });
    expect(note).toBeGreaterThan(0);
  }, 150_000);

  it('makes a post in each shape', async () => {
    const p = await project({ kind: 'POST', format: '1:1', offerText: '20% off' });
    await upload(p.id, 'PHOTO', photo);
    await settled(p.id);
    await render(p.id).expect(201);
    const r = (await until(p.id, (x) => !['QUEUED', 'RUNNING'].includes(x.renders[0].status))).renders[0];
    expect(r).toMatchObject({ status: 'SUCCEEDED', kind: 'POST', width: 1080, height: 1080, videoUrl: null });
    await request(app.getHttpServer()).get(`/api/v1/${r.coverUrl}`).expect(200).expect('Content-Type', 'image/jpeg');
  }, 60_000);

  it('stops when asked and gives the credit back', async () => {
    const p = await project({ durationSec: 30 });
    await upload(p.id, 'PHOTO', photo);
    await upload(p.id, 'VIDEO', clip);
    await settled(p.id);
    const left = async () => ((await mine('get').expect(200)).body as AiStudioOverviewDto).credits.freeLeft;
    const before = await left();
    const { body } = await render(p.id).expect(201);
    expect(await left()).toBe(before - 1);
    await until(p.id, (x) => x.renders[0].status === 'RUNNING');
    await mine('post', `projects/${p.id}/renders/${(body as AiStudioRenderDto).id}/cancel`).expect(200);
    expect(await left()).toBe(before);
    await new Promise((r) => setTimeout(r, 1500));
    expect((await load(p.id)).renders[0]).toMatchObject({ status: 'CANCELLED', videoUrl: null });
  }, 60_000);

  it('picks up work that a stopped server left behind, and gives up after three tries', async () => {
    const p = await project({ kind: 'POST' });
    await upload(p.id, 'PHOTO', photo);
    await settled(p.id);
    const owner = await prisma.salon.findUniqueOrThrow({ where: { id: shop.id } });
    const row = (attempts: number) => prisma.aiStudioRender.create({ data: { projectId: p.id, salonId: shop.id, requestedBy: owner.ownerUserId!, requestKey: randomUUID(), kind: 'POST', creditSource: 'FREE', consentAt: new Date(), settings: p.settings, status: 'RUNNING', attempts, heartbeatAt: new Date(Date.now() - 200_000) } });
    const lost = await row(1); const hopeless = await row(3);
    await worker.sweep();
    const done = await until(p.id, (x) => x.renders.every((r) => !['QUEUED', 'RUNNING'].includes(r.status)));
    expect(done.renders.find((r) => r.id === lost.id)!.status).toBe('SUCCEEDED');
    expect(done.renders.find((r) => r.id === hopeless.id)!.status).toBe('FAILED');
  }, 60_000);

  it('never spends more credits than there are, and a grant counts once', async () => {
    const used = await prisma.aiStudioRender.count({ where: { salonId: shop.id, creditSource: 'FREE', status: 'SUCCEEDED' } });
    await admins('patch', { freeMonthlyCredits: used + 1 }).expect(200);
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) { const p = await project({ kind: 'POST' }); await upload(p.id, 'PHOTO', photo); await settled(p.id); ids.push(p.id); }
    const codes = (await Promise.all(ids.map((id) => render(id)))).map((r) => r.status).sort();
    expect(codes).toEqual([201, 402, 402]);
    const grant = { salonId: shop.id, amount: 1, reason: 'Goodwill', grantKey: `test-${run}` };
    await Promise.all([admins('post', grant, '/credits'), admins('post', grant, '/credits')]);
    expect(((await mine('get').expect(200)).body as AiStudioOverviewDto).credits).toMatchObject({ freeLeft: 0, bonusLeft: 1 });
    await admins('patch', { freeMonthlyCredits: 100, maxDailyRendersPerSalon: 1 }).expect(200);
    expect((await render(ids[2])).status).toBe(429);
    await admins('patch', { maxDailyRendersPerSalon: 100 }).expect(200);
    const s = (await admins('get').expect(200)).body as AiStudioAdminDto;
    expect(s.stats.videosTotal).toBeGreaterThan(2);
    expect(s.stats.byCity[0].count).toBeGreaterThan(2);
  }, 90_000);

  it('orders, edits, captions, copies and deletes a project with all its files', async () => {
    const p = await project();
    const a = await upload(p.id, 'PHOTO', photo); const b = await upload(p.id, 'PHOTO', photo);
    const ready = await settled(p.id);
    expect(ready.media[1].notes).toContain('DUPLICATE');
    await mine('patch', `projects/${p.id}`, { mediaOrder: [b] }).expect(409);
    const changed = (await mine('patch', `projects/${p.id}`, { mediaOrder: [b, a], isFavorite: true, plannedFor: '2027-03-22', caption: 'Hi', settings: { ...p.settings, offerText: 'Flat ₹100 off' } }).expect(200)).body as AiStudioProjectDto;
    expect(changed.media.map((m) => m.id)).toEqual([b, a]);
    expect(changed).toMatchObject({ isFavorite: true, plannedFor: '2027-03-22', caption: 'Hi' });
    await mine('patch', `projects/${p.id}/media/${a}`, { role: 'AFTER', focus: { x: 0.2, y: 0.3 } }).expect(200);
    const caption = (await mine('post', `projects/${p.id}/captions`, { goal: 'OFFER', language: 'hi' }).expect(200)).body as { caption: string };
    expect(caption.caption).toContain('₹100');
    const copy = (await mine('post', `projects/${p.id}/duplicate`).expect(201)).body as AiStudioProjectDto;
    expect(copy.media.map((m) => m.status)).toEqual(['READY', 'READY']);
    const files = stored();
    await mine('delete', `projects/${p.id}`).expect(204);
    await mine('get', `projects/${p.id}`).expect(404);
    expect(stored()).toBe(files - 4);
    await request(app.getHttpServer()).get(`/api/v1/${copy.media[0].thumbUrl}`).expect(200);
    await mine('delete', `projects/${copy.id}/media/${copy.media[0].id}`).expect(204);
    expect(stored()).toBe(files - 6);
  }, 60_000);

  it('clears unfinished uploads and long unused projects, but keeps favourites', async () => {
    const old = await project(); const kept = await project(); const half = await project();
    const m = await begin(half.id, 'VIDEO', clip);
    await chunk(half.id, m.id, 0, clip.subarray(0, AI_STUDIO_LIMITS.chunkBytes)).expect(200);
    await mine('patch', `projects/${kept.id}`, { isFavorite: true }).expect(200);
    const long = new Date(Date.now() - 200 * 86_400_000);
    await prisma.$executeRaw`UPDATE ai_studio_projects SET "updatedAt" = ${long} WHERE id IN (${old.id}, ${kept.id})`;
    await prisma.aiStudioMedia.update({ where: { id: m.id }, data: { createdAt: long } });
    await worker.housekeeping();
    await mine('get', `projects/${old.id}`).expect(404);
    await mine('get', `projects/${kept.id}`).expect(200);
    expect((await load(half.id)).media).toHaveLength(0);
  });

  it('keeps the brand kit for the shop and hides the phone unless it is public', async () => {
    expect((await mine('patch', 'brand', { accentColor: '#112233', tagline: 'Sharp cuts', instagram: '@royal.cuts' }).expect(200)).body).toMatchObject({ accentColor: '#112233', tagline: 'Sharp cuts', phone: null });
    await mine('patch', 'brand', { accentColor: 'red' }).expect(400);
    const logo = await request(app.getHttpServer()).post(root(shop.id, 'brand/logo')).set('Authorization', `Bearer ${shop.token}`).attach('image', photo, 'l.jpg').expect(201);
    expect((logo.body as { logoUrl: string }).logoUrl).toBeTruthy();
    expect((await call('get', root(other.id), other.token).expect(200)).body).toMatchObject({ brand: { tagline: '', logoUrl: null } });
    expect((await mine('delete', 'brand/logo').expect(200)).body).toMatchObject({ logoUrl: null });
  });
});
