import { randomUUID } from 'crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { QUEUE_CLOSED_TODAY_MESSAGE, Role, SalonStatus, SessionAudience, UserStatus } from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { TokenService } from '../src/auth/services/token.service';

/**
 * "Close the live queue for today" on the real AppModule, guards and PostgreSQL.
 * SAFETY: refuses to run against anything but a local database and only touches rows it created.
 */
const LOCAL_DB = /@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL ?? '');
const maybe = LOCAL_DB ? describe : describe.skip;

maybe('Live queue closed for today (e2e, disposable local database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const digits = String(parseInt(run, 16) % 100_000_000).padStart(8, '0');
  const qrToken = `e2e${run}`.padEnd(48, '0');
  const tok: Record<string, string> = {};
  let salonId: string;
  let serviceId: string;
  let countryCode: string;
  let citySlug: string;

  const api = (method: 'get' | 'post' | 'patch', path: string, token?: string) => {
    const req = request(app.getHttpServer())[method](`/api/v1/${path}`);
    if (token) req.set('Authorization', `Bearer ${token}`);
    if (method !== 'get') req.set('Idempotency-Key', randomUUID());
    return req;
  };
  const intake = (body: object, token = tok.owner) =>
    api('patch', `dashboard/salons/${salonId}/intake`, token).send(body);
  const guest = (n: number) => ({ serviceIds: [serviceId], contactName: `Guest ${n}`, contactPhone: `+919${digits}${n}` });
  const profile = async () =>
    (await api('get', `salons/${countryCode.toLowerCase()}/${citySlug}/queue-closed-${run}`).expect(200)).body as Record<string, unknown>;
  const board = async (token = tok.owner) =>
    (await api('get', `dashboard/salons/${salonId}/queue`, token).expect(200)).body as { queueClosed: string | null; entries: { id: string }[] };

  beforeAll(async () => {
    const fixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = fixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    prisma = app.get(PrismaService);
    const tokens = app.get(TokenService);
    const user = (label: string) =>
      prisma.user.create({
        data: { email: `e2e-qclosed-${run}-${label}@example.test`, status: UserStatus.ACTIVE, emailVerifiedAt: new Date() },
      });

    const city = await prisma.city.findFirstOrThrow({ where: { countryCode: 'IN' } });
    countryCode = city.countryCode;
    citySlug = city.slug;
    const owner = await user('owner');
    const salon = await prisma.salon.create({
      data: {
        ownerUserId: owner.id,
        name: `Queue Closed ${run}`,
        slug: `queue-closed-${run}`,
        cityId: city.id,
        addressLine: '1 Test Road',
        status: SalonStatus.ACTIVE,
        publicQueueToken: qrToken,
        queueAutoAssignEnabled: false,
      },
    });
    salonId = salon.id;
    serviceId = (await prisma.service.create({ data: { salonId, name: 'Haircut', price: '250.00', durationMinutes: 30 } })).id;
    await prisma.userRole.create({ data: { userId: owner.id, role: Role.SALON_OWNER, salonId } });
    tok.owner = tokens.signAccessToken(owner.id, [Role.SALON_OWNER], SessionAudience.STAFF);
    const barber = await user('barber');
    await prisma.userRole.create({ data: { userId: barber.id, role: Role.SALON_STAFF, salonId } });
    tok.barber = tokens.signAccessToken(barber.id, [Role.SALON_STAFF], SessionAudience.STAFF);
    // Owns another shop only.
    const other = await user('other');
    tok.other = tokens.signAccessToken(other.id, [Role.SALON_OWNER], SessionAudience.STAFF);
    const customer = await user('customer');
    tok.customer = tokens.signAccessToken(customer.id, [Role.CUSTOMER], SessionAudience.CUSTOMER);
  }, 120_000);

  afterAll(async () => {
    await app.close();
  });

  it('closes for today: every customer join is refused with the reason, and people already waiting stay', async () => {
    const waiting = await api('post', `salons/${salonId}/queue/guest-join`).send(guest(1)).expect(201);
    const waitingId = (waiting.body as { id: string }).id;

    const closed = await intake({ queueClosedToday: true }).expect(200);
    expect(closed.body).toMatchObject({ queueClosedToday: true, queuePaused: false, bookingsPaused: false });
    const { queueClosedUntil } = await prisma.salon.findUniqueOrThrow({ where: { id: salonId } });
    expect(queueClosedUntil!.toISOString()).toMatch(/T18:30:00\.000Z$/); // midnight in India
    expect(queueClosedUntil!.getTime() - Date.now()).toBeLessThanOrEqual(24 * 3_600_000);

    const refused = { error: { code: 'QUEUE_CLOSED', message: QUEUE_CLOSED_TODAY_MESSAGE } };
    expect((await api('post', `salons/${salonId}/queue/guest-join`).send(guest(2)).expect(409)).body).toMatchObject(refused);
    expect((await api('post', `public-queue/${qrToken}/guest-join`).send(guest(2)).expect(409)).body).toMatchObject(refused);
    const account = { serviceIds: [serviceId], contactName: 'Asha', contactPhone: `+919${digits}3` };
    expect((await api('post', `salons/${salonId}/queue/join`, tok.customer).send(account).expect(409)).body).toMatchObject(refused);
    expect((await api('post', `public-queue/${qrToken}/join`, tok.customer).send(account).expect(409)).body).toMatchObject(refused);

    expect((await api('get', `public-queue/${qrToken}`).expect(200)).body).toMatchObject({
      queueAvailable: false,
      unavailableMessage: QUEUE_CLOSED_TODAY_MESSAGE,
    });
    expect(await profile()).toMatchObject({ queuePaused: true, queueClosedToday: true, bookingsPaused: false, isClosedForToday: false });
    const seen = await board(tok.barber);
    expect(seen.queueClosed).toBe('TODAY');
    expect(seen.entries.map((e) => e.id)).toEqual([waitingId]);
  });

  it('the shop can still add a customer at the counter while closed', async () => {
    await api('post', `dashboard/salons/${salonId}/queue/customers`, tok.barber).send({ name: 'Counter Customer' }).expect(201);
  });

  it('only the owner of this shop may change it', async () => {
    await intake({ queueClosedToday: false }, tok.barber).expect(403);
    await intake({ queueClosedToday: false }, tok.other).expect(403);
    await intake({ queueClosedToday: false }, tok.customer).expect(403);
    expect((await board()).queueClosed).toBe('TODAY');
  });

  it('opens again the same day when the owner says so', async () => {
    await intake({ queueClosedToday: false }).expect(200);
    await api('post', `salons/${salonId}/queue/guest-join`).send(guest(4)).expect(201);
    expect(await profile()).toMatchObject({ queuePaused: false, queueClosedToday: false });
  });

  it('opens again by itself on the next day, with nothing run or saved in between', async () => {
    await intake({ queueClosedToday: true }).expect(200);
    await prisma.salon.update({ where: { id: salonId }, data: { queueClosedUntil: new Date(Date.now() - 1000) } }); // midnight passed
    expect((await board()).queueClosed).toBeNull();
    expect((await api('get', `public-queue/${qrToken}`).expect(200)).body).toMatchObject({ queueAvailable: true });
    await api('post', `public-queue/${qrToken}/guest-join`).send(guest(5)).expect(201);
  });
});
