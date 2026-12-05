import { SiteMetricsService, normaliseVitalPath } from './site-metrics.service';

describe('SiteMetricsService', () => {
  const createMany = jest.fn();
  const prisma = { siteVisitor: { createMany } } as any;
  let service: SiteMetricsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new SiteMetricsService(prisma);
  });

  it('records one hashed visitor key and never stores the raw browser UUID', async () => {
    createMany.mockResolvedValue({ count: 1 });
    const id = '8d9e8c2a-f3aa-4d02-a03b-cf7e0afc4e19';

    await expect(
      service.recordUniqueVisitor(
        id,
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142.0',
      ),
    ).resolves.toBe(true);

    expect(createMany).toHaveBeenCalledTimes(1);
    const call = createMany.mock.calls[0][0];
    expect(call.skipDuplicates).toBe(true);
    expect(call.data[0].visitorKey).toHaveLength(64);
    expect(call.data[0].visitorKey).not.toContain(id);
  });

  it('returns false when the browser was already counted', async () => {
    createMany.mockResolvedValue({ count: 0 });

    await expect(
      service.recordUniqueVisitor(
        '8d9e8c2a-f3aa-4d02-a03b-cf7e0afc4e19',
        'Mozilla/5.0 Safari/605.1.15',
      ),
    ).resolves.toBe(false);
  });

  it('does not count obvious bots', async () => {
    await expect(
      service.recordUniqueVisitor(
        '8d9e8c2a-f3aa-4d02-a03b-cf7e0afc4e19',
        'Googlebot/2.1',
      ),
    ).resolves.toBe(false);

    expect(createMany).not.toHaveBeenCalled();
  });
});


describe('web vitals', () => {
  it('strips query strings and replaces ids so no booking or person id is stored', () => {
    expect(normaliseVitalPath('/dashboard/salons/8d9e8c2a-f3aa-4d02-a03b-cf7e0afc4e19/queue?tab=1')).toBe('/dashboard/salons/:id/queue');
    expect(normaliseVitalPath('/q/ckz1a2b3c4d5e6f7g8h9i0j1k2#x')).toBe('/q/:id');
    expect(normaliseVitalPath('/account/bookings/12345')).toBe('/account/bookings/:id');
    expect(normaliseVitalPath('/salons/delhi/hair-cut')).toBe('/salons/delhi/hair-cut');
    expect(normaliseVitalPath('')).toBe('/');
  });

  it('stores anonymous samples and ignores bots', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const service = new SiteMetricsService({ webVitalSample: { createMany } } as any);
    const input = { samples: [{ metric: 'LCP' as const, value: 1800, rating: 'good' as const, path: '/salons/x?ref=1', device: 'mobile' as const, connection: '4g' }] };

    await expect(service.recordVitals(input, 'Googlebot/2.1')).resolves.toBe(0);
    expect(createMany).not.toHaveBeenCalled();

    await expect(service.recordVitals(input, 'Mozilla/5.0 Chrome/142.0')).resolves.toBe(1);
    expect(createMany.mock.calls[0][0].data).toEqual([
      { metric: 'LCP', value: 1800, rating: 'good', path: '/salons/x', device: 'mobile', connection: '4g' },
    ]);
  });
});
