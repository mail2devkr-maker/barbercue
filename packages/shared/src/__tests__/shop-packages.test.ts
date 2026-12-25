import { createPackageSchema, packageExpiry, packageFullPrice, packageRefund } from '../shop-packages';

describe('shop packages', () => {
  it('pays back what was paid minus the used services at full price', () => {
    expect(packageRefund(1000, [])).toBe(1000);
    expect(packageRefund(1000, [250, 250])).toBe(500);
    expect(packageRefund(999.9, [100.1])).toBe(899.8);
    expect(packageRefund(1000, [250, 250, 250, 250, 250])).toBe(0);
  });
  it('adds up the full price', () => {
    expect(packageFullPrice([{ times: 5, fullPrice: 250 }, { times: 1, fullPrice: 99.5 }])).toBe(1349.5);
  });
  it('is valid for six calendar months', () => {
    expect(packageExpiry(new Date('2026-12-25T08:30:00Z')).toISOString()).toBe('2027-06-25T08:30:00.000Z');
    expect(packageExpiry(new Date('2026-08-31T08:30:00Z')).toISOString()).toBe('2027-02-28T08:30:00.000Z');
  });
  it('takes each service once', () => {
    const serviceId = '622a2462-48e0-4267-b2f1-85166cb8e793';
    expect(createPackageSchema.safeParse({ name: 'Hair', price: 1000, items: [{ serviceId, times: 5 }] }).success).toBe(true);
    expect(createPackageSchema.safeParse({ name: 'Hair', price: 1000, items: [{ serviceId, times: 5 }, { serviceId, times: 1 }] }).success).toBe(false);
  });
});
