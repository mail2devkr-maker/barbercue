import { dayText, isoToIst, istToIso, monthCells, shiftMonth, timeText } from '../../components/owner/kit';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

describe('owner kit dates (India time)', () => {
  it('sends the India time the owner picked, whatever zone the phone is in', () => {
    expect(istToIso('2026-12-24T10:30')).toBe('2026-12-24T05:00:00.000Z');
    expect(isoToIst('2026-12-24T05:00:00.000Z')).toBe('2026-12-24T10:30');
    expect(isoToIst(istToIso('2027-01-01T00:15'))).toBe('2027-01-01T00:15');
  });
  it('lays a month out Monday first with every day once', () => {
    const cells = monthCells('2026-12'); // 1 Dec 2026 is a Tuesday
    expect(cells[0]).toBe('');
    expect(cells[1]).toBe('2026-12-01');
    expect(cells.filter(Boolean)).toHaveLength(31);
    expect(monthCells('2028-02').filter(Boolean)).toHaveLength(29);
  });
  it('moves between months across a year', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });
  it('writes dates and times in plain words', () => {
    expect(dayText('2026-12-05')).toBe('5 Dec 2026');
    expect(timeText('00:15')).toBe('12:15 AM');
    expect(timeText('13:05')).toBe('1:05 PM');
  });
});
