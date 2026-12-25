import { Language } from '../enums';
import { pushCopyFor } from '../i18n';
import { MORNING_TASKS, cardTasks, morningLines, morningTaskText, type MorningReportDto } from '../morning-report';

const report: MorningReportDto = {
  salonId: 's1',
  salonName: 'Studio 360',
  currency: 'INR',
  date: '2026-12-25',
  today: { bookings: 1, firstAt: null, timezone: 'Asia/Kolkata' },
  yesterday: { customers: 0, earnings: null },
  tasks: MORNING_TASKS.map((task) => ({ task, count: 2 })),
};

describe('the morning report in words', () => {
  it('names every task in all three languages', () => {
    for (const task of MORNING_TASKS) {
      const [en, hi, roman] = [Language.EN, Language.HI, Language.HINGLISH].map((l) => morningTaskText(l, { task, count: 2 }));
      expect(en).toMatch(/^[\x20-\x7e]+$/);
      expect(hi).toMatch(/[ऀ-ॿ]/);
      expect(roman).not.toMatch(/[ऀ-ॿ]/);
    }
    expect(morningTaskText(Language.EN, { task: 'win_back', count: 1 })).toBe('Call back 1 old customer');
  });

  it('puts today and yesterday in one short sentence each', () => {
    expect(morningLines(Language.EN, report, '10:30 am')).toEqual({
      title: 'Your shop today',
      today: '1 booking today, next at 10:30 am.',
      yesterday: 'Yesterday: no visits recorded.',
    });
    expect(morningLines(Language.HI, { ...report, today: { ...report.today, bookings: 0 }, yesterday: { customers: 3, earnings: 1250 } }, null)).toMatchObject({
      today: 'आज अभी कोई बुकिंग नहीं है।',
      yesterday: 'कल: 3 ग्राहक, ₹1,250।',
    });
  });

  it('leaves out what the dashboard already asks in its own cards, and shows three at most', () => {
    expect(cardTasks(report).map((t) => t.task)).toEqual(['unpaid', 'win_back', 'photos']);
  });

  it('is still a sentence on a phone when there is nothing to count', () => {
    const quiet = { shopName: 'Studio 360', bookings: 0, firstTime: null, customers: 0, earnings: null, tasks: [{ task: 'offer' as const, count: 0 }] };
    expect(pushCopyFor(Language.EN).morningReport(quiet)).toEqual({ title: 'Good morning, Studio 360', body: 'To do: Start an offer.' });
    expect(pushCopyFor(Language.HI).morningReport(quiet)).toEqual({ title: 'सुप्रभात, Studio 360', body: 'आज करें: एक ऑफ़र शुरू करें।' });
  });
});
