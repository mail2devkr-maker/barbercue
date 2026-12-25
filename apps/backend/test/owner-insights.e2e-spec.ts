import { randomUUID } from 'crypto';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { Role, SalonStatus, SessionAudience, UserStatus, type OwnerInsightsDto, type OwnerOverviewDto } from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { TokenService } from '../src/auth/services/token.service';
import { addZonedCalendarDays, utcToZonedDateStr, zonedWallTimeToUtc } from '../src/common/timezone/timezone';

/**
 * The mobile dashboard's numbers against the REAL AppModule and PostgreSQL. Every expected figure
 * below is worked out by hand from the rows this file writes. Refuses anything but a local database.
 */
const LOCAL_DB = /@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL ?? '');
const maybe = LOCAL_DB ? describe : describe.skip;
const TZ = 'Asia/Kolkata';

maybe('Owner dashboard: overview additions and insights (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let tokens: TokenService;
  const run = randomUUID().slice(0, 8);
  const ids: Record<string, string> = {};
  const tok: Record<string, string> = {};
  const today = utcToZonedDateStr(new Date(), TZ);
  const day = (offset: number) => addZonedCalendarDays(today, offset);
  const at = (offset: number, time: string) => zonedWallTimeToUtc(day(offset), time, TZ)!;
  let sequence = 0;

  const get = (path: string, token?: string) => {
    const req = request(app.getHttpServer()).get(`/api/v1/dashboard/salons/${ids.salon}/${path}`);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };
  const setTarget = (body: object, token: string) =>
    request(app.getHttpServer())
      .patch(`/api/v1/dashboard/salons/${ids.salon}/revenue-target`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', randomUUID())
      .send(body);

  async function user(label: string, role: Role, salonId: string | null) {
    const row = await prisma.user.create({
      data: { email: `insights-${run}-${label}@example.test`, status: UserStatus.ACTIVE, emailVerifiedAt: new Date() },
    });
    await prisma.userRole.create({ data: { userId: row.id, role, salonId } });
    ids[label] = row.id;
    tok[label] = tokens.signAccessToken(row.id, [role], role === Role.CUSTOMER ? SessionAudience.CUSTOMER : SessionAudience.STAFF);
    return row.id;
  }

  async function staff(label: string, displayName: string) {
    const userId = await user(label, Role.SALON_STAFF, ids.salon);
    const row = await prisma.salonStaff.create({
      data: { salonId: ids.salon, userId, displayName, roleInSalon: 'BARBER', status: 'ACTIVE' },
    });
    ids[`${label}Staff`] = row.id;
  }

  type Status = 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW' | 'EXPIRED';
  async function booking(slot: Date, status: Status, over: { customer?: string; guest?: string; services?: string[]; source?: 'APP' | 'IN_SHOP'; cancelledAt?: Date; staffId?: string } = {}) {
    const services = over.services ?? ['haircut'];
    return prisma.booking.create({
      data: {
        salonId: ids.salon,
        customerId: over.customer ? ids[over.customer] : null,
        guestName: over.customer ? null : (over.guest ?? 'Guest'),
        serviceId: ids[services[0]],
        slotStart: slot,
        slotEnd: new Date(slot.getTime() + 30 * 60_000),
        status,
        source: over.source ?? (over.customer ? 'APP' : 'IN_SHOP'),
        idempotencyKey: randomUUID(),
        cancelledAt: over.cancelledAt ?? null,
        preferredStaffId: over.staffId ?? null,
        createdByUserId: over.customer ? null : ids.owner,
        createdAt: new Date(slot.getTime() - 3_600_000),
        services: {
          create: services.map((key, sortOrder) => ({
            serviceId: ids[key],
            sortOrder,
            serviceName: key === 'haircut' ? 'Haircut' : 'Beard Trim',
            durationMinutes: 15,
            price: key === 'haircut' ? '250.00' : '100.00',
          })),
        },
      },
    });
  }

  /** A completed queue entry with its session: a walk-in, or the check-in of a booking. */
  async function served(done: Date, staffLabel: string, over: { bookingId?: string; customer?: string; selfJoined?: boolean; addOn?: boolean } = {}) {
    sequence += 1;
    const entry = await prisma.queueEntry.create({
      data: {
        salonId: ids.salon,
        bookingId: over.bookingId ?? null,
        customerId: over.customer ? ids[over.customer] : null,
        serviceId: ids.haircut,
        source: over.bookingId ? 'APPOINTMENT' : 'WALK_IN',
        tokenNumber: sequence,
        status: 'COMPLETED',
        contactName: over.customer ? null : 'Walk-in',
        createdByUserId: over.selfJoined || over.bookingId ? null : ids.owner,
        joinedAt: new Date(done.getTime() - 40 * 60_000),
        serviceCompletedAt: done,
        ...(over.addOn ? { addOns: { create: [{ serviceId: ids.beard, name: 'Beard Trim', durationMinutes: 15, price: '100.00' }] } } : {}),
      },
    });
    await prisma.serviceSession.create({
      data: {
        queueEntryId: entry.id,
        staffId: ids[`${staffLabel}Staff`],
        chairId: ids.chair,
        serviceId: ids.haircut,
        status: 'COMPLETED',
        startedAt: new Date(done.getTime() - 30 * 60_000),
        endedAt: done,
      },
    });
    return entry;
  }

  async function invoice(serviceDate: Date, total: number, link: { bookingId?: string; queueEntryId?: string }, payments: { kind: 'PAYMENT' | 'REFUND'; amount: number; at: Date }[], status: 'ISSUED' | 'VOID' = 'ISSUED') {
    sequence += 1;
    await prisma.invoice.create({
      data: {
        salonId: ids.salon,
        sequence,
        number: `T-${sequence}`,
        sourceType: link.bookingId ? 'BOOKING' : 'QUEUE_ENTRY',
        ...link,
        currency: 'INR',
        subtotal: total,
        total,
        sellerLegalName: 'Insights Test',
        serviceDate,
        issuedAt: serviceDate,
        issuedByUserId: ids.owner,
        status,
        lines: { create: [{ serviceId: ids.haircut, description: 'Haircut', unitPrice: total, lineTotal: total, sortOrder: 0 }] },
        payments: {
          create: payments.map((p) => ({ salonId: ids.salon, kind: p.kind, method: 'CASH' as const, amount: p.amount, recordedAt: p.at, recordedByUserId: ids.owner })),
        },
      },
    });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    prisma = app.get(PrismaService);
    tokens = app.get(TokenService);

    const city = await prisma.city.create({
      data: { name: `Insights ${run}`, slug: `insights-${run}`, state: 'Odisha', country: 'India', countryCode: 'IN' },
    });
    const owner = await prisma.user.create({ data: { email: `insights-${run}-owner@example.test`, status: UserStatus.ACTIVE, emailVerifiedAt: new Date() } });
    ids.owner = owner.id;
    const makeSalon = (ownerUserId: string, name: string) =>
      prisma.salon.create({
        data: { ownerUserId, name: `${name} ${run}`, slug: `${name.toLowerCase()}-${run}`, cityId: city.id, addressLine: '1 Test Road', lat: 21.8, lng: 84, status: SalonStatus.ACTIVE, timezone: TZ, currency: 'INR' },
      });
    ids.salon = (await makeSalon(owner.id, 'Insights')).id;
    await prisma.userRole.create({ data: { userId: owner.id, role: Role.SALON_OWNER, salonId: ids.salon } });
    tok.owner = tokens.signAccessToken(owner.id, [Role.SALON_OWNER], SessionAudience.STAFF);
    const outsiderId = await user('outsider', Role.CUSTOMER, null);
    const other = await makeSalon(outsiderId, 'Elsewhere');
    await prisma.userRole.create({ data: { userId: outsiderId, role: Role.SALON_OWNER, salonId: other.id } });
    tok.outsider = tokens.signAccessToken(outsiderId, [Role.SALON_OWNER], SessionAudience.STAFF);

    ids.haircut = (await prisma.service.create({ data: { salonId: ids.salon, name: 'Haircut', price: '250.00', durationMinutes: 30 } })).id;
    ids.beard = (await prisma.service.create({ data: { salonId: ids.salon, name: 'Beard Trim', price: '100.00', durationMinutes: 15 } })).id;
    ids.chair = (await prisma.chair.create({ data: { salonId: ids.salon, label: 'Chair 1' } })).id;
    await staff('ravi', 'Ravi');
    await staff('sunil', 'Sunil');
    for (const label of ['regular', 'fresh', 'joiner']) await user(label, Role.CUSTOMER, null);

    // Before both periods: makes `regular` a returning customer.
    const old = await booking(at(-40, '10:00'), 'COMPLETED', { customer: 'regular' });
    await served(at(-40, '10:30'), 'ravi', { bookingId: old.id });

    // Previous period (day -14 .. -8): one walk-in, bill 200, paid 200.
    const before = await served(at(-10, '12:00'), 'sunil');
    await invoice(at(-10, '12:00'), 200, { queueEntryId: before.id }, [{ kind: 'PAYMENT', amount: 200, at: at(-10, '12:05') }]);

    // Period under test (day -7 .. -1).
    // 1. Regular: haircut + beard by app booking with Ravi. Bill 350, paid 350, 50 refunded.
    const b1 = await booking(at(-5, '18:00'), 'COMPLETED', { customer: 'regular', services: ['haircut', 'beard'] });
    await served(at(-5, '18:40'), 'ravi', { bookingId: b1.id });
    await invoice(at(-5, '18:40'), 350, { bookingId: b1.id }, [
      { kind: 'PAYMENT', amount: 350, at: at(-5, '18:45') },
      { kind: 'REFUND', amount: 50, at: at(-4, '09:00') },
    ]);
    // 2. Fresh: first visit, app booking with Ravi. Bill 250, only 100 paid.
    const b2 = await booking(at(-3, '18:30'), 'COMPLETED', { customer: 'fresh' });
    await served(at(-3, '19:05'), 'ravi', { bookingId: b2.id });
    await invoice(at(-3, '19:05'), 250, { bookingId: b2.id }, [{ kind: 'PAYMENT', amount: 100, at: at(-3, '19:10') }]);
    // 3. Joiner: joined the queue in FastQue, with a beard added at the chair. No bill.
    await served(at(-2, '11:40'), 'sunil', { customer: 'joiner', selfJoined: true, addOn: true });
    // 4. Guest typed in by the shop. A void bill must count as no bill.
    const guest = await served(at(-1, '23:50'), 'sunil');
    await invoice(at(-1, '23:50'), 999, { queueEntryId: guest.id }, [], 'VOID');
    // Cancelled in the period although its slot is far ahead; a no-show; an expired hold that never counts.
    await booking(at(5, '10:00'), 'CANCELLED', { customer: 'fresh', cancelledAt: at(-2, '10:00') });
    await booking(at(-2, '15:00'), 'NO_SHOW', { customer: 'fresh' });
    await booking(at(-2, '16:00'), 'EXPIRED', { customer: 'fresh' });

    await prisma.inventoryProduct.create({ data: { salonId: ids.salon, name: 'Gel', normalizedName: 'gel', unit: 'EACH', reorderThreshold: 2 } });
    await prisma.inventoryProduct.create({ data: { salonId: ids.salon, name: 'Wax', normalizedName: 'wax', unit: 'EACH', reorderThreshold: 2, isActive: false } });
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  const week = async (): Promise<OwnerInsightsDto> => (await get(`insights?from=${day(-7)}&to=${day(-1)}`, tok.owner).expect(200)).body;

  it('is for the shop owner only', async () => {
    const path = `insights?from=${day(-7)}&to=${day(-1)}`;
    await get(path).expect(401);
    await get(path, tok.ravi).expect(403);
    await get(path, tok.regular).expect(403);
    await get(path, tok.outsider).expect(403);
    await setTarget({ dailyRevenueTarget: 100 }, tok.ravi).expect(403);
    await setTarget({ dailyRevenueTarget: 100 }, tok.outsider).expect(403);
  });

  it('refuses impossible dates', async () => {
    await get('insights', tok.owner).expect(400);
    await get(`insights?from=${day(-1)}&to=${day(-7)}`, tok.owner).expect(400);
    await get(`insights?from=${day(-500)}&to=${day(-1)}`, tok.owner).expect(400);
    await get('insights?from=2026-02-31&to=2026-03-01', tok.owner).expect(400);
  });

  it('adds up money that was recorded, bills, and estimates as three separate things', async () => {
    const body = await week();
    expect(body).toMatchObject({ previousFrom: day(-14), previousTo: day(-8), previousCutAtSameTime: false, unit: 'day', currency: 'INR' });
    expect(body.revenue).toEqual({
      hasRecordedPayments: true,
      recorded: { current: 400, previous: 200, changePercent: 100 }, // 350 - 50 + 100
      averageBill: 300, // (350 + 250) / 2, the void bill ignored
      previousAverageBill: 200,
      averageBillChangePercent: 50,
      billCount: 2,
      invoicedAmount: 600,
      outstandingCount: 2, // the refunded 50 is owed again, and 150 of the second bill
      outstandingAmount: 200,
      estimatedServiceValue: 1200, // 350 + 250 + 350 + 250
    });
    expect(body.series).toHaveLength(7);
    expect(body.series.reduce((sum, p) => sum + p.recordedRevenue, 0)).toBe(400);
    expect(body.series.find((p) => p.key === day(-4))?.recordedRevenue).toBe(-50);
  });

  it('counts each visit once, and its services separately', async () => {
    const body = await week();
    expect(body.customers).toEqual({
      served: { current: 4, previous: 1, changePercent: 300 },
      newCustomers: 2,
      returningCustomers: 1,
      returningPercent: 33.3,
      guestVisits: 1,
      acquiredThroughFastQue: 2,
    });
    expect(body.services).toMatchObject({ completed: { current: 6, previous: 1 }, bookings: 3, liveQueue: 3 });
    expect(body.services.top).toEqual([
      { serviceId: ids.haircut, name: 'Haircut', completedCount: 4, sharePercent: 66.7 },
      { serviceId: ids.beard, name: 'Beard Trim', completedCount: 2, sharePercent: 33.3 },
    ]);
    expect(body.series.reduce((sum, p) => sum + p.customersServed, 0)).toBe(4);
    // 23:50 shop time belongs to that day, not to the UTC day.
    expect(body.series.find((p) => p.key === day(-1))?.customersServed).toBe(1);
  });

  it('gives each staff member their own services and recorded money', async () => {
    const { staff: rows, revenue } = await week();
    expect(rows.map(({ displayName, servicesToday, servicesInPeriod, customersInPeriod, servicesAllTime, recordedRevenue }) => [displayName, servicesToday, servicesInPeriod, customersInPeriod, servicesAllTime, recordedRevenue])).toEqual([
      ['Ravi', 0, 3, 2, 4, 400],
      ['Sunil', 0, 3, 2, 4, 0],
    ]);
    expect(rows.reduce((sum, row) => sum + row.recordedRevenue, 0)).toBe(revenue.recorded.current);
  });

  it('reports cancellations, no-shows, busy hours and reasons for its suggestions', async () => {
    const body = await week();
    expect(body.cancellations.cancelled).toEqual({ current: 1, previous: 0, changePercent: null });
    expect(body.cancellations.noShow.current).toBe(1);
    expect(body.cancellations.noShowRatePercent).toBe(33.3); // 1 of 3 closed appointments
    expect(body.byHour.find((row) => row.hour === 18)?.visits).toBe(2);
    expect(body.byHour.reduce((sum, row) => sum + row.visits, 0)).toBe(4);
    expect(body.recommendations).toEqual([
      { code: 'OUTSTANDING_PAYMENTS', action: 'INVOICES', facts: { count: 2, amount: 200 } },
      { code: 'UNBILLED_VISITS', action: 'INVOICES', facts: { visits: 2, served: 4 } },
      { code: 'LOW_STOCK', action: 'INVENTORY', facts: { count: 1 } },
    ]);
  });

  it('compares an unfinished day with the same time of the previous day, and agrees with the overview', async () => {
    const now = new Date();
    const minute = 60_000;
    const paid = await served(new Date(now.getTime() - minute), 'ravi');
    await invoice(now, 80, { queueEntryId: paid.id }, [{ kind: 'PAYMENT', amount: 80, at: new Date(now.getTime() - minute) }]);
    // Yesterday, five minutes later than now: must not be in the comparison.
    const later = new Date(now.getTime() - 86_400_000 + 5 * minute);
    if (utcToZonedDateStr(later, TZ) === day(-1) && utcToZonedDateStr(new Date(now.getTime() - minute), TZ) === today) {
      const missed = await served(later, 'sunil');
      await invoice(later, 60, { queueEntryId: missed.id }, [{ kind: 'PAYMENT', amount: 60, at: later }]);
      const body: OwnerInsightsDto = (await get(`insights?from=${today}&to=${today}`, tok.owner).expect(200)).body;
      const overview: OwnerOverviewDto = (await get('overview', tok.owner).expect(200)).body;
      expect(body.previousCutAtSameTime).toBe(true);
      expect(body.unit).toBe('hour');
      expect(body.series).toHaveLength(24);
      expect(body.revenue.recorded).toEqual({ current: 80, previous: 0, changePercent: null });
      expect(body.revenue.recorded.current).toBe(overview.kpis.recordedRevenueToday);
      expect(body.staff.find((row) => row.displayName === 'Ravi')?.servicesToday).toBe(1);
    }
  });

  it('saves, shows, validates and clears the daily target', async () => {
    expect((await get('overview', tok.owner).expect(200)).body.dailyRevenueTarget).toBeNull();
    await setTarget({ dailyRevenueTarget: 5000.5 }, tok.owner).expect(200);
    expect((await get('overview', tok.owner).expect(200)).body.dailyRevenueTarget).toBe(5000.5);
    for (const bad of [0, -5, 1.234, 10_000_001, '500'])
      await setTarget({ dailyRevenueTarget: bad }, tok.owner).expect(400);
    await setTarget({}, tok.owner).expect(400);
    await setTarget({ dailyRevenueTarget: null }, tok.owner).expect(200);
    expect((await get('overview', tok.owner).expect(200)).body.dailyRevenueTarget).toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: ids.salon, action: 'SALON_REVENUE_TARGET_CHANGED' } })).toBe(2);
  });

  it("splits today's appointments into groups that add up, and names the next one", async () => {
    await booking(at(0, '00:01'), 'COMPLETED');
    await booking(at(0, '00:02'), 'CANCELLED', { cancelledAt: new Date() });
    await booking(at(0, '00:03'), 'NO_SHOW');
    await booking(at(0, '00:04'), 'CONFIRMED'); // started, still open
    await booking(at(1, '09:00'), 'CONFIRMED', { customer: 'fresh' });
    await booking(at(1, '08:00'), 'CONFIRMED', { guest: 'Asha', services: ['haircut', 'beard'], staffId: ids.sunilStaff });
    const body: OwnerOverviewDto = (await get('overview', tok.owner).expect(200)).body;
    expect(body.bookingsToday).toEqual({ total: 4, upcoming: 0, inProgress: 1, completed: 1, cancelled: 1, noShow: 1 });
    expect(body.nextAppointment).toMatchObject({ customerName: 'Asha', serviceNames: ['Haircut', 'Beard Trim'], staffName: 'Sunil', slotStart: at(1, '08:00').toISOString() });
    expect(body.lowStockCount).toBe(1);
    expect([true, false, null]).toContain(body.withinOpeningHours);
  });
});
