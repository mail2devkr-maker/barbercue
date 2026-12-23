import { randomUUID } from 'crypto';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { PopularServicesDto, SalonServiceMatchesDto, ServiceCatalogueDto } from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Service-first discovery and booking-history popularity over the REAL AppModule and PostgreSQL.
 * SAFETY: only runs against a local database whose name ends in _e2e, in a city it creates itself.
 */
const DATABASE_URL = process.env.DATABASE_URL ?? '';
const maybe = /@(127\.0\.0\.1|localhost)[:/]/.test(DATABASE_URL) && /_e2e(\?|$)/.test(DATABASE_URL) ? describe : describe.skip;

maybe('Service catalogue and matches (e2e, disposable local database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const city = `svc-city-${run}`;
  const ids: Record<string, string> = {};
  const get = async <T>(path: string, status = 200) =>
    (await request(app.getHttpServer()).get(`/api/v1/${path}`).expect(status)).body as T;

  async function salon(label: string, status: 'ACTIVE' | 'SUSPENDED', services: Array<[string, string, string, number, boolean?]>) {
    const row = await prisma.salon.create({
      data: {
        ownerUserId: ids.user, name: `${label} ${run}`, slug: `${label}-${run}`, cityId: ids.city, addressLine: '1 Test Road',
        lat: 21.85, lng: 84, status, timezone: 'Asia/Kolkata', currency: 'INR',
        services: { create: services.map(([name, category, price, durationMinutes, isActive = true]) => ({ name, category, price, durationMinutes, isActive })) },
      },
      include: { services: true },
    });
    ids[label] = row.id;
    for (const s of row.services) ids[`${label}:${s.name}`] = s.id;
  }

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    prisma = app.get(PrismaService);
    ids.user = (await prisma.user.create({ data: { email: `e2e-svc-${run}@example.test` } })).id;
    ids.city = (await prisma.city.create({ data: { name: `Svc City ${run}`, slug: city, state: 'Test', country: 'India', countryCode: 'IN' } })).id;
    await salon('full', 'ACTIVE', [["Men's Haircut", 'Hair', '250.00', 30], ["Men's Beard Trim", 'Beard', '99.50', 15], ['Old Service', 'Hair', '1.00', 5, false]]);
    await salon('part', 'ACTIVE', [["Men's Haircut", "Men's Hair", '120.00', 20]]);
    await salon('hidden', 'SUSPENDED', [["Men's Haircut", 'Hair', '1.00', 5]]);
    for (let n = 0; n < 3; n++) {
      await prisma.queueEntry.create({
        data: { salonId: ids.full, serviceId: ids["full:Men's Haircut"], customerId: ids.user, tokenNumber: n + 1, status: 'COMPLETED', source: 'WALK_IN' },
      });
    }
  }, 120_000);

  afterAll(async () => {
    const salonIds = [ids.full, ids.part, ids.hidden].filter(Boolean);
    await prisma.queueEntry.deleteMany({ where: { salonId: { in: salonIds } } });
    await prisma.service.deleteMany({ where: { salonId: { in: salonIds } } });
    await prisma.salon.deleteMany({ where: { id: { in: salonIds } } });
    await prisma.city.deleteMany({ where: { id: ids.city } });
    await prisma.user.deleteMany({ where: { id: ids.user } });
    await app.close();
  });

  it('merges the same service across ACTIVE salons and ignores suspended salons and inactive services', async () => {
    const body = await get<ServiceCatalogueDto>(`salons/service-catalogue?countryCode=IN&city=${city}`);
    expect(body.items).toHaveLength(2);
    expect(body.items[0]).toMatchObject({ gender: 'MEN', salonCount: 2, priceMin: 120, priceMax: 250, durationMin: 20, durationMax: 30 });
    expect(body.popularKeys).toEqual([body.items[0].key]);
  });

  it('returns complete matches first with the salon’s own ids and exact total', async () => {
    const { items } = await get<ServiceCatalogueDto>(`salons/service-catalogue?countryCode=IN&city=${city}`);
    const keys = items.map((i) => i.key);
    const body = await get<SalonServiceMatchesDto>(`salons/service-matches?countryCode=IN&city=${city}&keys=${encodeURIComponent(keys.join(','))}`);
    expect(body.items.map((m) => m.salon.id)).toEqual([ids.full, ids.part]);
    expect(body.items[0]).toMatchObject({ missingKeys: [], totalPrice: 349.5, totalMinutes: 45 });
    expect(body.items[0].services.map((s) => s.id)).toEqual([ids["full:Men's Haircut"], ids["full:Men's Beard Trim"]]);
    expect(body.items[1].missingKeys).toEqual([keys[1]]);
  });

  it('rejects a match request without services', () => get(`salons/service-matches?countryCode=IN&city=${city}`, 400));

  it('publishes only ids of services with enough real visits', async () => {
    const body = await get<PopularServicesDto>(`salons/${ids.full}/booking/popular-services`);
    expect(body.serviceIds).toEqual([ids["full:Men's Haircut"]]);
    expect(await get<PopularServicesDto>(`salons/${ids.part}/booking/popular-services`)).toMatchObject({ serviceIds: [] });
  });
});
