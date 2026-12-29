import { addressAbroad, earliestSalonRequest, indianPhone, looksLikeSalon, parseSalonMenu, salonCallsOpen, salonCheckSchema, salonRequestCallSchema, salonTimeProblem, salonWindowProblem } from '../salon-requests';

const ist = (s: string) => new Date(`${s}:00+05:30`);
const any = { openMinute: null, closeMinute: null, closedDays: [] };

describe('salon requests', () => {
  it('shows customers only names that read like a salon', () => {
    const yes = ['Looks Salon', 'Malik Unisex Salon & Academy', 'Seema Beauty Parlour', 'Geetanjali Studio', 'Jawed Habib Noida Sec-76', 'Nail Glory', 'Cut & Style', 'Kashish Makeovers', 'LOOKS Mall Of India', 'Body Spa and Salon'];
    const no = ['Dr. Tushar Agrawal | Best Pediatrician & Child Specialist', 'Ayush academy', 'Gearshift Motorcycles', 'OYO 10806 Sector 50', 'Dermalinksclinic', 'Jamia Nagar Okhla Properties', 'Tempus Beauty Academy', 'Mahi Boutique', 'Star Hair Wig Centre', 'Regenix Hair Transplant & Skin Center', 'Tyagi Exports', 'AOS products private limited'];
    expect(yes.filter((n) => !looksLikeSalon(n))).toEqual([]);
    expect(no.filter(looksLikeSalon)).toEqual([]);
  });
  it('knows salon chains and other spellings, but no academy or shop', () => {
    const yes = ['Truefitt & Hill India', 'B Blunt Mini', 'DBlunt', 'Green Trends', 'Headmasters Vasant Vihar', 'Rawls.Golfcourse', 'NOITRE Noida', 'Marco Aldany India', 'Affinity Express', 'Ivoryroom - Sector 18', 'Grace N Blonds', 'Sunny Barbar Shop', 'SuperKuts Pitampura', 'Cutandstyle_sector14', 'The Pasithea Spalon', 'NishNails', 'The_Hair_Empire', 'thehaircabinofficial', 'Tony & Guy Saket'];
    const no = ['Blossom Nail Studio & Academy', 'Shiv Shakti Arts Laser cutting', 'Bombay Shaving Company', 'The Chemist24', 'Natural Hair patch/wig kanpur', 'VLCC'];
    expect(yes.filter((n) => !looksLikeSalon(n))).toEqual([]);
    expect(no.filter(looksLikeSalon)).toEqual([]);
  });
  it('repairs Indian numbers and refuses those of other countries', () => {
    expect(['+919548263317', '09548263317', '9548263317', '+19899846261', '+1204319922', '+911123362012'].map(indianPhone)).toEqual(['+919548263317', '+919548263317', '+919548263317', '+919899846261', '+911204319922', '+911123362012']);
    expect(['+18005085830', '+9118001234567'].map(indianPhone)).toEqual(['18005085830', '18001234567']);
    expect(['+447506782422', '+351927792866', '+923057304518', '+966536033890', '+97757590633', '+94763823800', '+639531355129', '+12015550123', '+8861147061300', '', null].filter((x) => indianPhone(x))).toEqual([]);
  });
  it('knows an address in another country', () => {
    expect(['USA', 'Al Mubarraz, Al Ahsa, Saudi Arabia\n', '5 Main Road, Lahore'].map(addressAbroad)).toEqual([true, true, true]);
    expect(['Ground Floor, Elan Miracle Mall, beside California Burrito', 'Dlf Mall Of India', '7th Avenue, Gaur City-1', '', null].some(addressAbroad)).toBe(false);
  });
  it('reads a price list as it is written down on the phone', () => {
    expect(parseSalonMenu('Haircut 150\nFacial - from Rs. 1,799/-\nHair spa: ₹599 onwards\nhaircut 200\nJust a note\n500\nKeratin 3,499.00')).toEqual([
      { name: 'Haircut', price: 150, from: false },
      { name: 'Facial', price: 1799, from: true },
      { name: 'Hair spa', price: 599, from: true },
      { name: 'Keratin', price: 3499, from: false },
    ]);
    expect(parseSalonMenu(null)).toEqual([]);
  });
  it('takes half an hour to four hours on one day, inside the opening hours', () => {
    const p = (a: string, b: string, h: { openMinute: number | null; closeMinute: number | null; closedDays: number[] } = any) => salonWindowProblem(ist(a), ist(b), h);
    expect(p('2027-01-05T16:00', '2027-01-05T18:00')).toBeNull();
    expect([p('2027-01-05T16:00', '2027-01-05T16:15'), p('2027-01-05T12:00', '2027-01-05T17:00'), p('2027-01-05T23:00', '2027-01-06T01:00'), p('2027-01-05T18:00', '2027-01-05T16:00')]).toEqual(['WINDOW', 'WINDOW', 'WINDOW', 'WINDOW']);
    expect(p('2027-01-05T18:00', '2027-01-05T20:30', { openMinute: 600, closeMinute: 1200, closedDays: [] })).toBe('CLOSED_HOURS');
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
