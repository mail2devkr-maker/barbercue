import type { TipStaffRowDto } from '@barbercue/shared';
import { mapRazorpayTransfer } from '../pay/gateway/razorpay.gateway';
import { csv, lastDays, lastMonths, lastWeeks, percent, rangeStarts, trend } from './tip-reports.service';
import { renderTipStatement } from './tip-statement-pdf';
import { isGuestOrderKey, isHandoffKey, guestOrderKey, handoffKey } from './tips-config';

describe('tip report periods', () => {
  it('covers every day, week (from Monday) and month without a gap', () => {
    expect(lastDays('2026-03-02', 3)).toEqual(['2026-02-28', '2026-03-01', '2026-03-02']);
    // 2026-12-26 is a Saturday.
    expect(lastWeeks('2026-12-26', 2)).toEqual(['2026-12-14', '2026-12-21']);
    expect(lastMonths('2026-02-10', 3)).toEqual(['2025-12-01', '2026-01-01', '2026-02-01']);
  });

  it('puts every tip into exactly one period and keeps empty ones', () => {
    const days = [{ day: '2026-12-20', paise: 100, count: 1 }, { day: '2026-12-21', paise: 200, count: 2 }, { day: '2026-12-26', paise: 300, count: 1 }];
    const t = trend(days, ['2026-12-07', '2026-12-14', '2026-12-21']);
    expect(t.map((p) => p.paise)).toEqual([0, 100, 500]);
    expect(t.reduce((a, p) => a + p.count, 0)).toBe(4);
  });

  it('picks days, weeks or months by the length of the range', () => {
    expect(rangeStarts('2026-01-01', '2026-01-31')).toHaveLength(31);
    expect(rangeStarts('2026-01-01', '2026-03-01')).toHaveLength(9);
    expect(rangeStarts('2025-11-15', '2026-12-26').slice(0, 3)).toEqual(['2025-11-15', '2025-12-01', '2026-01-01']);
    expect(rangeStarts('2026-02-01', '2026-01-01')).toEqual(['2026-02-01']);
  });

  it('never divides by nothing, and a CSV cell cannot become a formula', () => {
    expect(percent(1, 0)).toBeNull();
    expect(percent(1, 3)).toBe(33.3);
    expect(csv(['Name'], [['=HYPERLINK("x")']]).toString('utf8')).not.toMatch(/[\n,"]=HYPERLINK/);
  });
});

describe('statement PDF', () => {
  const row = (i: number) => ({ id: `${i}`, reference: `TIP-${i}`, paymentStatus: 'CONFIRMED', settlementStatus: i % 2 ? 'SETTLED' : 'PENDING', amountPaise: 1000, netPaise: 1000, services: ['Haircut', 'A very long service name that does not fit the column'], createdAt: '2026-12-01T10:00:00Z', confirmedAt: '2026-12-01T10:00:00Z' }) as unknown as TipStaffRowDto;
  const pages = (n: number) => {
    const pdf = renderTipStatement({ staffName: 'Ravi', salonName: 'Test', from: null, to: null, timeZone: 'Asia/Kolkata', truncated: false, rows: Array.from({ length: n }, (_, i) => row(i)) }).toString('latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    return (pdf.match(/\/Type\s*\/Page\b/g) ?? []).length;
  };
  it('uses one page for none or a few, and as many as needed for a long list', () => {
    expect(pages(0)).toBe(1);
    expect(pages(5)).toBe(1);
    expect(pages(120)).toBeGreaterThanOrEqual(3);
  });
});

describe('Razorpay transfer answers', () => {
  it('"processed" is not "settled": only settlement_status says the bank paid out', () => {
    expect(mapRazorpayTransfer({ id: 'trf_1', recipient: 'acc_1', amount: 5000, status: 'processed', settlement_status: 'pending' })).toMatchObject({ status: 'processed', settlementStatus: 'pending', utr: null, reversedPaise: 0 });
    expect(mapRazorpayTransfer({ id: 'trf_1', recipient: 'acc_1', amount: 5000, status: 'processed', settlement_status: 'settled', recipient_settlement: { utr: 'U1' }, amount_reversed: 1000 })).toMatchObject({ settlementStatus: 'settled', utr: 'U1', reversedPaise: 1000 });
    expect(mapRazorpayTransfer({ id: 'trf_1', recipient: 'acc_1', amount: 5000, status: 'something-new', settlement_status: 'odd' })).toMatchObject({ status: 'pending', settlementStatus: null });
  });
});

describe('order keys', () => {
  beforeAll(() => { process.env.JWT_ACCESS_SECRET ??= 'unit-test-only-secret-000000000000'; });
  it('a key opens its own order only, and one kind never works as the other', () => {
    expect(isGuestOrderKey('o-1', guestOrderKey('o-1'))).toBe(true);
    expect(isGuestOrderKey('o-2', guestOrderKey('o-1'))).toBe(false);
    const k = handoffKey('o-1', 'c-1');
    expect(isHandoffKey('o-1', 'c-1', k)).toBe(true);
    expect(isHandoffKey('o-2', 'c-1', k)).toBe(false);
    expect(isHandoffKey('o-1', 'c-2', k)).toBe(false);
    expect(isGuestOrderKey('o-1', k)).toBe(false);
    expect(isHandoffKey('o-1', 'c-1', guestOrderKey('o-1'))).toBe(false);
    expect(isHandoffKey('o-1', 'c-1', undefined)).toBe(false);
  });
});
