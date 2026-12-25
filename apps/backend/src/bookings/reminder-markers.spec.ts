import { movedBookingMarkers, reminderMarkers } from './reminder-markers';

const now = new Date('2026-12-25T06:00:00.000Z');
const inHours = (h: number) => new Date(now.getTime() + h * 3_600_000);

describe('reminder markers', () => {
  it('a booking for the day after tomorrow gets both early reminders', () => {
    expect(reminderMarkers(inHours(40), now)).toEqual({
      dayReminderSentAt: null,
      soonReminderSentAt: null,
    });
  });

  it('a booking for later today gets only the one two hours before', () => {
    expect(reminderMarkers(inHours(6), now)).toEqual({
      dayReminderSentAt: now,
      soonReminderSentAt: null,
    });
  });

  it('a booking for the next hours gets neither', () => {
    expect(reminderMarkers(inHours(2), now)).toEqual({
      dayReminderSentAt: now,
      soonReminderSentAt: now,
    });
  });

  it('a moved booking starts over, including the short reminder and the "I\'m coming"', () => {
    expect(movedBookingMarkers(inHours(40), now)).toEqual({
      dayReminderSentAt: null,
      soonReminderSentAt: null,
      reminderSentAt: null,
      arrivalAlertSentAt: null,
      visitCheckSentAt: null,
      customerComingAt: null,
    });
  });
});
