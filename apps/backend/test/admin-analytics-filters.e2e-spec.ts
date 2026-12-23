import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  BookingStatus,
  QueueEntrySource,
  QueueEntryStatus,
} from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  ADMIN_TIMESERIES_METRICS,
  Role,
  SessionAudience,
  UserStatus,
  type AdminDashboardDto,
  type AdminLocationOptionDto,
  type AdminSalonOptionDto,
  type AdminTimeseriesDto,
} from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { TokenService } from '../src/auth/services/token.service';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Salon / location filters and the home dashboard figures, against a known synthetic dataset on a
 * disposable local PostgreSQL. The dataset sits in a far-past month no other suite uses.
 */
const LOCAL_DB = /@(127\.0\.0\.1|localhost)[:/]/.test(
  process.env.DATABASE_URL ?? '',
);
const maybe = LOCAL_DB ? describe : describe.skip;
const RANGE = 'from=2019-03-01&to=2019-03-31';

maybe('admin analytics filters (e2e, disposable local database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const run = randomUUID().replace(/-/g, '').slice(0, 8);
  const auth: Record<string, string> = {};
  const salons: Record<string, { id: string; publicId: string }> = {};
  const cities: Record<string, string> = {};
  let n = 0;

  const get = async <T>(path: string, status = 200, who = 'viewer') =>
    (
      await request(app.getHttpServer())
        .get(`/api/v1/admin/analytics/${path}`)
        .set('Authorization', `Bearer ${auth[who]}`)
        .expect(status)
    ).body as T;

  const totals = async (filter: string, extra = '') => {
    const out: Record<string, number> = {};
    // At most six metrics per request.
    for (let i = 0; i < ADMIN_TIMESERIES_METRICS.length; i += 6) {
      const dto = await get<AdminTimeseriesDto>(
        `timeseries?${RANGE}&granularity=month&metrics=${ADMIN_TIMESERIES_METRICS.slice(i, i + 6).join(',')}${filter}${extra}`,
      );
      for (const s of dto.series) out[s.metric] = s.values[0] ?? -1;
    }
    return out;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    prisma = app.get(PrismaService);
    const tokens = app.get(TokenService);

    const account = (label: string) =>
      prisma.user.create({
        data: {
          email: `filters-${run}-${label}@example.test`,
          emailVerifiedAt: new Date(),
          status: UserStatus.ACTIVE,
        },
      });
    for (const [label, role, audience] of [
      ['viewer', Role.PLATFORM_VIEWER, SessionAudience.ADMIN],
      ['hr', Role.HR_ADMIN, SessionAudience.ADMIN],
      ['customer', Role.CUSTOMER, SessionAudience.CUSTOMER],
    ] as const) {
      const user = await account(label);
      await prisma.userRole.create({
        data: { userId: user.id, role, salonId: null },
      });
      auth[label] = tokens.signAccessToken(user.id, [role], audience);
    }

    const owner = await account('owner');
    const alice = await account('alice');
    const bob = await account('bob');
    for (const label of ['north', 'south']) {
      const city = await prisma.city.create({
        data: {
          name: `${label === 'north' ? 'Northville' : 'Southville'} ${run}`,
          slug: `filters-${label}-${run}`,
          state: 'Synthetic',
          country: 'India',
          countryCode: 'IN',
        },
      });
      cities[label] = city.id;
    }
    // Two salons in the north (one area typed two ways), one in the south.
    for (const [label, city, area] of [
      ['a', 'north', `Lake Road ${run}`],
      ['b', 'north', `lake road ${run} `],
      ['c', 'south', null],
    ] as const) {
      const salon = await prisma.salon.create({
        data: {
          ownerUserId: owner.id,
          name: `50%_Off ${label} ${run}`,
          slug: `filters-${label}-${run}`,
          cityId: cities[city],
          localityText: area,
          addressLine: 'Synthetic address',
          createdAt: new Date('2019-03-02T06:00:00Z'),
        },
      });
      salons[label] = salon;
      const service = await prisma.service.create({
        data: {
          salonId: salon.id,
          name: label === 'c' ? `cut ${run}` : `Cut ${run}`,
          durationMinutes: 30,
          price: 100,
        },
      });
      const booking = (status: BookingStatus, customerId: string) => {
        const at = new Date('2019-03-10T06:00:00Z');
        return prisma.booking.create({
          data: {
            salonId: salon.id,
            serviceId: service.id,
            slotStart: at,
            slotEnd: new Date(at.getTime() + 1_800_000),
            createdAt: at,
            source: 'WEB',
            idempotencyKey: `filters-${run}-${++n}`,
            status,
            customerId,
          },
        });
      };
      await booking(BookingStatus.COMPLETED, alice.id);
      if (label === 'a') {
        await booking(BookingStatus.COMPLETED, bob.id);
        await booking(BookingStatus.CANCELLED, bob.id);
        await booking(BookingStatus.NO_SHOW, bob.id);
        await booking(BookingStatus.CONFIRMED, bob.id);
        await booking(BookingStatus.EXPIRED, bob.id);
        const joinedAt = new Date('2019-03-12T06:00:00Z');
        const startedAt = new Date('2019-03-12T06:20:00Z');
        const entry = await prisma.queueEntry.create({
          data: {
            salonId: salon.id,
            serviceId: service.id,
            source: QueueEntrySource.WALK_IN,
            status: QueueEntryStatus.COMPLETED,
            tokenNumber: 1,
            joinedAt,
            serviceStartedAt: startedAt,
          },
        });
        const staff = await prisma.salonStaff.create({
          data: { salonId: salon.id, userId: owner.id, displayName: 'QA', roleInSalon: 'BARBER' },
        });
        const chair = await prisma.chair.create({
          data: { salonId: salon.id, label: '1' },
        });
        await prisma.serviceSession.create({
          data: {
            queueEntryId: entry.id,
            staffId: staff.id,
            chairId: chair.id,
            serviceId: service.id,
            status: 'COMPLETED',
            startedAt,
            endedAt: new Date('2019-03-12T07:20:00Z'),
          },
        });
      }
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  it('applies a salon filter to every KPI', async () => {
    expect(await totals(`&salonId=${salons.a.id}`)).toEqual({
      appointmentsBooked: 6,
      appointmentsCompleted: 2,
      walkInsServed: 1,
      completedVisits: 3,
      cancelled: 1,
      noShow: 1,
      cancellationRatePercent: 25,
      completedServiceValuePaise: 30000,
      serviceHours: 1,
      newSalons: 1,
      uniqueCustomers: 2,
      newCustomers: 2,
      averageWaitMinutes: 20,
    });
    const c = await totals(`&salonId=${salons.c.id}`);
    expect(c).toMatchObject({
      appointmentsBooked: 1,
      completedVisits: 1,
      cancelled: 0,
      serviceHours: 0,
      averageWaitMinutes: -1,
    });
  });

  it('applies city and area filters, ignoring case and spaces in the area', async () => {
    const city = await totals(`&cityId=${cities.north}`);
    expect(city).toMatchObject({
      appointmentsBooked: 7,
      completedVisits: 4,
      newSalons: 2,
      serviceHours: 1,
      uniqueCustomers: 2,
      completedServiceValuePaise: 40000,
    });
    const area = encodeURIComponent(`LAKE road ${run}`);
    expect(await totals(`&cityId=${cities.north}&area=${area}`)).toEqual(city);
    // A salon outside the chosen place matches nothing.
    expect(
      await totals(`&salonId=${salons.c.id}&cityId=${cities.north}`),
    ).toMatchObject({ appointmentsBooked: 0, completedVisits: 0, newSalons: 0 });
  });

  it('applies the filter to the comparison period too', async () => {
    const dto = await get<AdminTimeseriesDto>(
      `timeseries?from=2019-04-01&to=2019-04-30&granularity=month&compare=previous&metrics=completedVisits&salonId=${salons.b.id}`,
    );
    expect(dto.series[0].values).toEqual([0]);
    // The previous 30 days (2-31 March) hold exactly this salon's one visit.
    expect(dto.series[0].previousValues).toEqual([1]);
  });

  it('suggests salons by a few letters or by Shop ID, inside the chosen place', async () => {
    const find = (q: string, more = '') =>
      get<AdminSalonOptionDto[]>(
        `salon-options?q=${encodeURIComponent(q)}${more}`,
      );
    // % and _ are ordinary characters, not wildcards.
    const byName = await find(`50%_off`);
    expect(byName.map((s) => s.id)).toEqual(
      expect.arrayContaining(Object.values(salons).map((s) => s.id)),
    );
    expect(byName.every((s) => s.name.toLowerCase().includes('50%_off'))).toBe(
      true,
    );
    expect((await find(salons.b.publicId.toLowerCase()))[0].id).toBe(
      salons.b.id,
    );
    const number = String(Number(salons.b.publicId.split('-').pop()));
    expect((await find(number))[0].id).toBe(salons.b.id);
    expect(
      (await find('50%_off', `&cityId=${cities.south}`)).map((s) => s.id),
    ).toEqual([salons.c.id]);
    expect(Object.keys(byName[0]).sort()).toEqual(
      ['area', 'city', 'cityId', 'id', 'name', 'publicId', 'status'],
    );
  });

  it('suggests cities and areas with salon counts', async () => {
    const cityHits = await get<AdminLocationOptionDto[]>(
      `location-options?q=${encodeURIComponent(`northville ${run}`)}`,
    );
    expect(cityHits).toEqual([
      expect.objectContaining({ cityId: cities.north, area: null, salons: 2 }),
    ]);
    const areaHits = await get<AdminLocationOptionDto[]>(
      `location-options?q=${encodeURIComponent(`lake road ${run}`)}`,
    );
    expect(areaHits).toHaveLength(1);
    expect(areaHits[0]).toMatchObject({ cityId: cities.north, salons: 2 });
  });

  it('builds the dashboard from the same definitions', async () => {
    const d = await get<AdminDashboardDto>(`dashboard?${RANGE}`);
    expect(d.outcomes).toEqual({ completed: 4, open: 1, cancelled: 1, noShow: 1 });
    expect(d.completionRatePercent).toEqual({ current: 66.7, previous: null });
    expect(d.averageWaitMinutes.current).toBe(20);
    expect(d.uniqueCustomers.current).toBe(2);
    expect(d.newCustomers.current).toBe(2);
    expect(d.activatedSalons.current).toBe(3);
    const north = d.cities.find((c) => c.cityId === cities.north);
    expect(north).toMatchObject({ salons: 2, bookings: 6, completed: 3, completionRatePercent: 60 });
    // "Cut" and "cut" are one service.
    expect(d.servicesCompleted).toBe(5);
    expect(d.topServices).toHaveLength(1);
    expect(d.topServices[0]).toMatchObject({ completed: 5, sharePercent: 100 });
    const today = await get<{ events: Record<string, { count: number }> }>('today');
    expect(Object.keys(today.events).sort()).toEqual(
      ['booked', 'cancelled', 'completed', 'newSalons', 'noShow', 'walkInsServed'],
    );
  });

  it('keeps every new route to leadership and the read-only viewer, and validates input', async () => {
    for (const path of ['salon-options?q=a', 'location-options?q=a', `dashboard?${RANGE}`, 'today']) {
      await get(path, 403, 'hr');
      await get(path, 403, 'customer');
    }
    await get('salon-options?q=', 400);
    await get(`timeseries?${RANGE}&metrics=cancelled&area=x`, 400);
    await get(`timeseries?${RANGE}&metrics=cancelled&salonId=${encodeURIComponent("a' OR 1=1")}`, 400);
  });
});
