import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  Role,
  SALON_VIDEO_UPLOAD,
  SessionAudience,
  UserStatus,
} from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { TokenService } from '../src/auth/services/token.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { box, mp4 } from './helpers/video-fixtures';

process.env.JWT_ACCESS_SECRET ??= 'test-only-salon-videos-e2e-secret';
const LOCAL_DB = /@(127\.0\.0\.1|localhost)[:/]/.test(
  process.env.DATABASE_URL ?? '',
);
const maybe = LOCAL_DB ? describe : describe.skip;

/** Real AppModule, JWT and role guards, disk storage and PostgreSQL. Loopback databases only. */
maybe('Shop videos (disposable PostgreSQL e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let tokens: TokenService;
  const run = randomUUID().slice(0, 8);
  const dir = mkdtempSync(join(tmpdir(), 'salon-videos-'));
  const shop = { id: '', token: '' };
  const other = { id: '', token: '' };
  let staffToken = '';
  let customerToken = '';
  let adminToken = '';

  const url = (salonId: string, id = '') =>
    `/api/v1/dashboard/salons/${salonId}/videos${id && `/${id}`}`;
  const send = (
    salonId: string,
    token: string,
    body = mp4(),
    name = 'tour.mp4',
  ) =>
    request(app.getHttpServer())
      .post(url(salonId))
      .set('Authorization', `Bearer ${token}`)
      .attach('video', body, name);
  const list = async () =>
    (
      await request(app.getHttpServer())
        .get(url(shop.id))
        .set('Authorization', `Bearer ${shop.token}`)
        .expect(200)
    ).body as { id: string }[];
  const remove = (salonId: string, id: string, token: string) =>
    request(app.getHttpServer())
      .delete(url(salonId, id))
      .set('Authorization', `Bearer ${token}`);
  const storedFiles = () => {
    const path = join(dir, 'salons', shop.id, 'videos');
    return existsSync(path) ? readdirSync(path) : [];
  };

  const user = async (
    name: string,
    role: Role,
    salonId: string | null,
    audience: SessionAudience,
  ) => {
    const row = await prisma.user.create({
      data: {
        email: `${name}-${run}@example.test`,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    await prisma.userRole.create({ data: { userId: row.id, role, salonId } });
    return {
      id: row.id,
      token: tokens.signAccessToken(row.id, [role], audience),
    };
  };

  beforeAll(async () => {
    process.env.STORAGE_DRIVER = 'local';
    process.env.LOCAL_STORAGE_DIR = dir;
    process.env.LOCAL_STORAGE_PUBLIC_BASE_URL = 'http://files.example.test';
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    prisma = app.get(PrismaService);
    tokens = app.get(TokenService);
    const city = await prisma.city.findFirstOrThrow({
      where: { slug: 'jharsuguda' },
    });
    for (const [target, name] of [
      [shop, 'video-shop'],
      [other, 'video-other'],
    ] as const) {
      const owner = await prisma.user.create({
        data: {
          email: `${name}-${run}@example.test`,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      });
      const salon = await prisma.salon.create({
        data: {
          ownerUserId: owner.id,
          name: `${name} ${run}`,
          slug: `${name}-${run}`,
          cityId: city.id,
          addressLine: 'Disposable test address',
        },
      });
      await prisma.userRole.create({
        data: { userId: owner.id, role: Role.SALON_OWNER, salonId: salon.id },
      });
      target.id = salon.id;
      target.token = tokens.signAccessToken(
        owner.id,
        [Role.SALON_OWNER],
        SessionAudience.STAFF,
      );
    }
    staffToken = (
      await user(
        'video-staff',
        Role.SALON_STAFF,
        shop.id,
        SessionAudience.STAFF,
      )
    ).token;
    customerToken = (
      await user(
        'video-customer',
        Role.CUSTOMER,
        null,
        SessionAudience.CUSTOMER,
      )
    ).token;
    adminToken = (
      await user(
        'video-admin',
        Role.PLATFORM_ADMIN,
        null,
        SessionAudience.ADMIN,
      )
    ).token;
  }, 120_000);

  afterEach(async () => {
    await prisma.salonVideo.deleteMany({ where: { salonId: shop.id } });
    rmSync(join(dir, 'salons'), { recursive: true, force: true });
  });
  afterAll(async () => {
    await app?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('uploads, lists and deletes, and leaves the photo records alone', async () => {
    const { body } = await send(shop.id, shop.token).expect(201);
    expect(body).toMatchObject({
      mimeType: 'video/mp4',
      sizeBytes: mp4().length,
    });
    expect(await list()).toHaveLength(1);
    expect(storedFiles()).toHaveLength(1);
    expect(await prisma.photo.count({ where: { salonId: shop.id } })).toBe(0);
    await remove(shop.id, body.id, shop.token).expect(204);
    expect(await list()).toHaveLength(0);
    expect(storedFiles()).toHaveLength(0);
  });

  it('keeps exactly three when eight uploads arrive together, with no leftover files', async () => {
    const statuses = (
      await Promise.all(
        Array.from({ length: 8 }, () => send(shop.id, shop.token)),
      )
    ).map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(3);
    expect(statuses.filter((s) => s === 409)).toHaveLength(5);
    expect(await list()).toHaveLength(3);
    expect(storedFiles()).toHaveLength(3);
    const refused = await send(shop.id, shop.token).expect(409);
    expect(refused.body.error.code).toBe('VIDEO_LIMIT_REACHED');
    await remove(shop.id, (await list())[0].id, shop.token).expect(204);
    await send(shop.id, shop.token).expect(201);
  });

  it('keeps the total within 3 MB when large uploads arrive together', async () => {
    const big = Buffer.concat([mp4(), box('free', Buffer.alloc(1_400_000))]);
    const results = await Promise.all(
      Array.from({ length: 3 }, () => send(shop.id, shop.token, big)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 409]);
    expect(results.find((r) => r.status === 409)?.body.error.code).toBe(
      'VIDEO_TOTAL_SIZE_REACHED',
    );
    expect(storedFiles()).toHaveLength(2);
    await send(shop.id, shop.token).expect(201); // a small one still fits
  });

  it('is closed to other shops, staff, customers and signed-out visitors', async () => {
    const { body } = await send(shop.id, shop.token).expect(201);
    for (const token of [other.token, staffToken, customerToken]) {
      await request(app.getHttpServer())
        .get(url(shop.id))
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
      await send(shop.id, token).expect(403);
      await remove(shop.id, body.id, token).expect(403);
    }
    await request(app.getHttpServer()).get(url(shop.id)).expect(401);
    // Another owner cannot reach the video through their own shop either.
    await remove(other.id, body.id, other.token).expect(404);
    expect(await list()).toHaveLength(1);
  });

  it('lets an admin manage them, as with photos, and records it', async () => {
    const { body } = await send(shop.id, adminToken).expect(201);
    await remove(shop.id, body.id, adminToken).expect(204);
    const logs = await prisma.auditLog.findMany({
      where: { entityId: body.id },
    });
    expect(logs.map((l) => l.action).sort()).toEqual([
      'ADMIN_SALON_VIDEO_ADDED',
      'ADMIN_SALON_VIDEO_REMOVED',
    ]);
  });

  it('refuses the wrong type, a wrong extension and an oversized file', async () => {
    await send(
      shop.id,
      shop.token,
      Buffer.from('<html>not a video, just named like one</html>'),
    ).expect(415);
    await send(shop.id, shop.token, mp4(), 'tour.html').expect(415);
    await send(
      shop.id,
      shop.token,
      Buffer.alloc(SALON_VIDEO_UPLOAD.maxTotalBytes + 1),
    ).expect(413);
    expect(await list()).toHaveLength(0);
    expect(storedFiles()).toHaveLength(0);
  });

  it('appears on the public shop page, with nothing but its id and url, until deleted', async () => {
    const { body } = await send(shop.id, shop.token).expect(201);
    await prisma.salon.update({
      where: { id: shop.id },
      data: { status: 'ACTIVE' },
    });
    const publicVideos = async () =>
      (
        await request(app.getHttpServer())
          .get(`/api/v1/salons/in/jharsuguda/video-shop-${run}`)
          .expect(200)
      ).body.videos as unknown;
    expect(await publicVideos()).toEqual([{ id: body.id, url: body.url }]);
    await remove(shop.id, body.id, shop.token).expect(204);
    expect(await publicVideos()).toEqual([]);
  });
});
