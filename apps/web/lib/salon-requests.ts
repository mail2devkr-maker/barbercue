import type { SalonHours, SalonRequestStatus } from "@barbercue/shared";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const clock = (minute: number) => {
  const h = Math.floor(minute / 60);
  return `${((h + 11) % 12) + 1}:${String(minute % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
export const closedDayNames = (h: SalonHours) => h.closedDays.map((d) => DAYS[d]);
export const visitTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
/** The same time as it is said on the phone, in Hindi. */
export const spokenTime = (iso: string) =>
  new Date(iso).toLocaleString("hi-IN", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", dayPeriod: "short", timeZone: "Asia/Kolkata" });

/** The date and time a person picks are always Indian time, wherever the browser is. */
export const fromIst = (date: string, time: string): string | null => {
  const d = new Date(`${date}T${time}:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
/** yyyy-mm-dd and hh:mm of a moment in India. */
export const toIst = (d: Date): [string, string] => {
  const s = new Date(d.getTime() + 330 * 60_000).toISOString();
  return [s.slice(0, 10), s.slice(11, 16)];
};
/** "10:30" to minutes since midnight; empty means not known. */
export const toMinute = (t: string): number | null => (/^\d\d:\d\d$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);

export const REQUEST_STATUS: Record<SalonRequestStatus, { label: string; tone: "ok" | "wait" | "off"; help: string }> = {
  ASKING: { label: "Asking the salon", tone: "wait", help: "Your visit is not booked yet. We are calling the salon and will tell you its answer." },
  OTHER_TIME: { label: "Another time offered", tone: "wait", help: "The salon cannot take your time and offers another one." },
  CONFIRMED: { label: "The salon said yes", tone: "ok", help: "The salon expects you at this time. You pay at the salon." },
  DECLINED: { label: "Not possible", tone: "off", help: "The salon cannot take this visit. Please choose another salon." },
  NO_REPLY: { label: "Salon not reached", tone: "off", help: "We could not reach the salon in time. Your visit is not booked." },
  CANCELLED: { label: "Cancelled", tone: "off", help: "You cancelled this request." },
};
/** Address, sector and city, without repeating what the address already says. */
export const placeText = (x: { addressLine: string | null; locality: string | null; city: string | null }) => {
  const flat = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
  const line = flat(x.addressLine ?? "");
  return [x.addressLine, ...[x.locality, x.city].filter((v) => v && !(flat(v) && line.includes(flat(v))))].filter(Boolean).join(", ");
};
