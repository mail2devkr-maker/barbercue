/** A reminder a day before is only useful for a booking arranged clearly earlier than that. */
export const DAY_REMINDER_MIN_NOTICE_MINUTES = 27 * 60;
export const SOON_REMINDER_MIN_NOTICE_MINUTES = 3 * 60;

/**
 * The reminder marks a booking gets when its time is set (made or moved). One arranged too shortly
 * before is born "already reminded": nobody needs to hear about what they booked a moment ago.
 */
export function reminderMarkers(slotStart: Date, now: Date = new Date()) {
  const minutes = (slotStart.getTime() - now.getTime()) / 60_000;
  return {
    dayReminderSentAt: minutes < DAY_REMINDER_MIN_NOTICE_MINUTES ? now : null,
    soonReminderSentAt: minutes < SOON_REMINDER_MIN_NOTICE_MINUTES ? now : null,
  };
}

/** A moved booking starts over: its reminders, the arrival question and the customer's "I'm coming". */
export function movedBookingMarkers(slotStart: Date, now: Date = new Date()) {
  return {
    ...reminderMarkers(slotStart, now),
    reminderSentAt: null,
    arrivalAlertSentAt: null,
    visitCheckSentAt: null,
    customerComingAt: null,
  };
}
