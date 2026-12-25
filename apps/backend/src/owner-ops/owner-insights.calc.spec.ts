import {
  bookingsTodayFrom,
  bucketKey,
  bucketKeys,
  classifyCustomers,
  compare,
  percentOf,
  previousPeriod,
  recommend,
  serviceCount,
  topServices,
  unitFor,
  weekdayOccurrences,
  type RecommendationFacts,
  type VisitFact,
} from './owner-insights.calc';

const visit = (over: Partial<VisitFact> = {}): VisitFact => ({
  id: 'v',
  channel: 'BOOKING',
  customerId: null,
  at: new Date('2026-12-20T06:00:00Z'),
  arrivedAt: new Date('2026-12-20T05:30:00Z'),
  staffId: 's1',
  viaFastQue: false,
  billed: true,
  services: [{ id: 'cut', name: 'Haircut', pricePaise: 20000 }],
  ...over,
});

describe('insights periods', () => {
  it('compares with the same number of days just before, across a month end', () => {
    expect(previousPeriod('2026-12-24', '2026-12-24')).toMatchObject({
      previousFrom: '2026-12-23',
      previousTo: '2026-12-23',
    });
    expect(previousPeriod('2026-12-01', '2026-12-07')).toMatchObject({
      previousFrom: '2026-11-24',
      previousTo: '2026-11-30',
    });
  });

  it('picks hours, days, weeks or months by length', () => {
    expect(unitFor('2026-12-24', '2026-12-24')).toBe('hour');
    expect(unitFor('2026-12-18', '2026-12-24')).toBe('day');
    expect(unitFor('2026-11-24', '2026-12-24')).toBe('day');
    expect(unitFor('2026-10-01', '2026-12-24')).toBe('week');
    expect(unitFor('2026-01-01', '2026-12-24')).toBe('month');
  });

  it('gives every date of a range exactly one listed bucket', () => {
    for (const [from, to] of [
      ['2026-12-18', '2026-12-24'],
      ['2026-10-01', '2026-12-24'],
      ['2026-01-15', '2026-12-24'],
    ]) {
      const unit = unitFor(from, to);
      const keys = bucketKeys(from, to, unit);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys[0]).toBe(from);
      for (const date of [from, '2026-12-20', to])
        expect(keys).toContain(bucketKey(date, 9, unit, from));
    }
    expect(bucketKeys('2026-12-24', '2026-12-24', 'hour')).toHaveLength(24);
  });

  it('counts how often each weekday occurs', () => {
    // 2026-12-24 is a Thursday.
    expect(weekdayOccurrences('2026-12-17', '2026-12-24')).toEqual([
      1, 1, 1, 1, 2, 1, 1,
    ]);
  });
});

describe('insights arithmetic', () => {
  it('never invents a percentage without a previous figure', () => {
    expect(compare(500, 0).changePercent).toBeNull();
    expect(compare(112, 100).changePercent).toBe(12);
    expect(compare(50, 100).changePercent).toBe(-50);
    expect(percentOf(1, 0)).toBeNull();
  });

  it('counts a multi-service visit once as a customer and once per service', () => {
    const visits = [
      visit({
        services: [
          { id: 'cut', name: 'Haircut', pricePaise: 20000 },
          { id: 'beard', name: 'Beard', pricePaise: 10000 },
        ],
      }),
      visit({ id: 'w', channel: 'LIVE_QUEUE' }),
    ];
    expect(visits).toHaveLength(2);
    expect(serviceCount(visits)).toBe(3);
    expect(topServices(visits, 8)).toEqual([
      { serviceId: 'cut', name: 'Haircut', completedCount: 2, sharePercent: 66.7 },
      { serviceId: 'beard', name: 'Beard', completedCount: 1, sharePercent: 33.3 },
    ]);
  });

  it('keeps shares relative to all services even when the list is cut', () => {
    const visits = [visit(), visit(), visit({ services: [{ id: 'spa', name: 'Spa', pricePaise: 1 }] })];
    expect(topServices(visits, 1)).toEqual([
      expect.objectContaining({ name: 'Haircut', sharePercent: 66.7 }),
    ]);
  });
});

describe('new and returning customers', () => {
  it('never puts one account in both groups, and keeps guests apart', () => {
    const result = classifyCustomers(
      [
        visit({ customerId: 'old', viaFastQue: true }),
        visit({ customerId: 'fresh', viaFastQue: true }),
        visit({ customerId: 'fresh', at: new Date('2026-12-21T06:00:00Z') }),
        visit({ customerId: 'shop' }),
        visit(),
      ],
      new Set(['old']),
    );
    expect(result).toEqual({
      newCustomers: 2,
      returningCustomers: 1,
      returningPercent: 33.3,
      guestVisits: 1,
      acquiredThroughFastQue: 1,
    });
  });

  it('uses the first visit, not the latest, to say who brought the customer', () => {
    const later = visit({ customerId: 'a', viaFastQue: true, at: new Date('2026-12-22T06:00:00Z') });
    const first = visit({ customerId: 'a', viaFastQue: false });
    expect(classifyCustomers([later, first], new Set()).acquiredThroughFastQue).toBe(0);
  });

  it('has no returning percentage without known customers', () => {
    expect(classifyCustomers([visit()], new Set()).returningPercent).toBeNull();
  });
});

describe("today's appointments", () => {
  const now = new Date('2026-12-24T09:00:00Z');
  const row = (status: string, time: string, checkedIn = false) => ({
    status,
    slotStart: new Date(`2026-12-24T${time}:00Z`),
    checkedIn,
  });

  it('puts every appointment in exactly one group and skips expired holds', () => {
    const result = bookingsTodayFrom(
      [
        row('CONFIRMED', '10:00'),
        row('PENDING_PAYMENT', '11:00'),
        row('CONFIRMED', '10:30', true), // checked in early
        row('CONFIRMED', '08:00'), // started, not closed
        row('COMPLETED', '07:00'),
        row('CANCELLED', '12:00'),
        row('NO_SHOW', '06:00'),
        row('EXPIRED', '13:00'),
      ],
      now,
    );
    expect(result).toEqual({
      total: 7,
      upcoming: 2,
      inProgress: 2,
      completed: 1,
      cancelled: 1,
      noShow: 1,
    });
    const { total, ...parts } = result;
    expect(Object.values(parts).reduce((a, b) => a + b, 0)).toBe(total);
  });
});

describe('recommendations', () => {
  const quiet: RecommendationFacts = {
    days: 30,
    unbilledVisits: 0,
    outstandingCount: 0,
    outstandingAmount: 0,
    lowStockCount: 0,
    noShows: 0,
    noShowRatePercent: null,
    cancelled: 0,
    cancellationRatePercent: null,
    revenue: compare(0, 0),
    visits: compare(0, 0),
    averageBill: null,
    previousAverageBill: null,
    byHour: [],
    byWeekday: [],
    weekdayOccurrences: [4, 4, 4, 4, 5, 5, 4],
    newCustomers: 0,
    returningCustomers: 0,
    returningPercent: null,
  };
  const codes = (over: Partial<RecommendationFacts>) =>
    recommend({ ...quiet, ...over }).map((r) => r.code);

  it('says nothing without a reason', () => {
    expect(recommend(quiet)).toEqual([]);
  });

  it('carries the numbers that triggered it', () => {
    expect(
      recommend({ ...quiet, outstandingCount: 2, outstandingAmount: 650 }),
    ).toEqual([
      {
        code: 'OUTSTANDING_PAYMENTS',
        action: 'INVOICES',
        facts: { count: 2, amount: 650 },
      },
    ]);
  });

  it('needs a real sample before judging no-shows, cancellations or a drop', () => {
    expect(codes({ noShows: 2, noShowRatePercent: 50 })).toEqual([]);
    expect(codes({ noShows: 3, noShowRatePercent: 12 })).toEqual(['NO_SHOWS']);
    expect(codes({ cancelled: 2, cancellationRatePercent: 60 })).toEqual([]);
    expect(codes({ cancelled: 4, cancellationRatePercent: 20 })).toEqual(['CANCELLATIONS']);
    expect(codes({ revenue: compare(50, 100), visits: compare(1, 2) })).toEqual([]);
    expect(codes({ revenue: compare(50, 100), visits: compare(4, 9) })).toEqual(['REVENUE_DOWN']);
    expect(codes({ revenue: compare(95, 100), visits: compare(9, 9) })).toEqual([]);
  });

  it('names a peak hour only when it stands out', () => {
    expect(codes({ byHour: [{ hour: 18, visits: 8 }, { hour: 11, visits: 13 }] })).toEqual(['PEAK_HOUR']);
    expect(codes({ byHour: [{ hour: 18, visits: 5 }] })).toEqual([]);
  });

  it('finds a quiet weekday by average, and never a day with no visits at all', () => {
    const byHour = Array.from({ length: 12 }, (_, i) => ({ hour: 9 + i, visits: 5 }));
    const byWeekday = [
      { dayOfWeek: 0, visits: 20 },
      { dayOfWeek: 2, visits: 4 },
      { dayOfWeek: 3, visits: 16 },
      { dayOfWeek: 6, visits: 20 },
    ];
    const found = recommend({ ...quiet, byHour, byWeekday });
    expect(found).toEqual([
      {
        code: 'QUIET_WEEKDAY',
        action: 'OFFERS',
        facts: { dayOfWeek: 2, average: 1, usual: 3.8 },
      },
    ]);
  });

  it('is capped, most urgent first', () => {
    const all = codes({
      outstandingCount: 1,
      unbilledVisits: 1,
      lowStockCount: 1,
      noShows: 5,
      noShowRatePercent: 30,
      cancelled: 5,
      cancellationRatePercent: 30,
      revenue: compare(1, 100),
      visits: compare(1, 100),
      byHour: [{ hour: 18, visits: 50 }],
    });
    expect(all).toHaveLength(6);
    expect(all[0]).toBe('OUTSTANDING_PAYMENTS');
  });
});
