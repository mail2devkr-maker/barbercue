import { earliestSalonRequest, looksLikeSalon, salonCallsOpen, salonCheckSchema, salonRequestCallSchema, salonTimeProblem } from '../salon-requests';

const ist = (s: string) => new Date(`${s}:00+05:30`);
const any = { openMinute: null, closeMinute: null, closedDays: [] };

describe('salon requests', () => {
  it('shows customers only names that read like a salon', () => {
    const yes = ['Looks Salon', 'Malik Unisex Salon & Academy', 'Seema Beauty Parlour', 'Geetanjali Studio', 'Jawed Habib Noida Sec-76', 'Nail Glory', 'Cut & Style', 'Kashish Makeovers', 'LOOKS Mall Of India', 'Body Spa and Salon'];
    const no = ['Dr. Tushar Agrawal | Best Pediatrician & Child Specialist', 'Ayush academy', 'Gearshift Motorcycles', 'OYO 10806 Sector 50', 'Dermalinksclinic', 'Jamia Nagar Okhla Properties', 'Tempus Beauty Academy', 'Mahi Boutique', 'Star Hair Wig Centre', 'Regenix Hair Transplant & Skin Center', 'Tyagi Exports', 'AOS products private limited'];
    expect(yes.filter((n) => !looksLikeSalon(n))).toEqual([]);
    expect(no.filter(looksLikeSalon)).toEqual([]);
  });
  it('calls salons from 10 AM to 7 PM in India', () => {
    expect(['2027-01-05T09:59', '2027-01-05T10:00', '2027-01-05T18:59', '2027-01-05T19:00'].map((t) => salonCallsOpen(ist(t)))).toEqual([false, true, true, false]);
  });
  it('leaves two calling hours before the visit', () => {
    expect(earliestSalonRequest(ist('2027-01-05T14:00'))).toEqual(ist('2027-01-05T16:00'));
    expect(earliestSalonRequest(ist('2027-01-05T07:00'))).toEqual(ist('2027-01-05T12:00'));
    expect(earliestSalonRequest(ist('2027-01-05T02:00'))).toEqual(ist('2027-01-05T12:00'));
    expect(earliestSalonRequest(ist('2027-01-05T19:00'))).toEqual(ist('2027-01-06T12:00'));
    expect(earliestSalonRequest(ist('2027-01-05T23:50'))).toEqual(ist('2027-01-06T12:00'));
  });
  it('refuses times that are too soon, too far or when the salon is closed', () => {
    const now = ist('2027-01-05T11:00'); // a Tuesday
    const h = { openMinute: 600, closeMinute: 1200, closedDays: [3] };
    expect(salonTimeProblem(ist('2027-01-05T12:30'), now, any)).toBe('TOO_SOON');
    expect(salonTimeProblem(ist('2027-01-20T12:00'), now, any)).toBe('TOO_FAR');
    expect(salonTimeProblem(ist('2027-01-06T12:00'), now, h)).toBe('CLOSED_DAY');
    expect(salonTimeProblem(ist('2027-01-07T09:30'), now, h)).toBe('CLOSED_HOURS');
    expect(salonTimeProblem(ist('2027-01-07T20:00'), now, h)).toBe('CLOSED_HOURS');
    expect(salonTimeProblem(ist('2027-01-07T19:30'), now, h)).toBeNull();
    expect(salonTimeProblem(ist('2027-01-07T05:00'), now, any)).toBeNull();
  });
  it('needs both hours, and another time exactly when one is offered', () => {
    expect(salonCheckSchema.safeParse({ outcome: 'YES', openMinute: 600 }).success).toBe(false);
    expect(salonCheckSchema.safeParse({ outcome: 'YES', openMinute: 600, closeMinute: 1200 }).success).toBe(true);
    const askedAt = '2027-01-06T06:30:00.000Z';
    expect(salonRequestCallSchema.safeParse({ outcome: 'OTHER_TIME', askedAt }).success).toBe(false);
    expect(salonRequestCallSchema.safeParse({ outcome: 'YES', askedAt, otherTime: askedAt }).success).toBe(false);
    expect(salonRequestCallSchema.safeParse({ outcome: 'YES', askedAt }).success).toBe(true);
  });
});
