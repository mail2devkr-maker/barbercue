import type { SalonHours, SalonRequestStatus } from "@barbercue/shared";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const clock = (minute: number) => {
  const h = Math.floor(minute / 60);
  return `${((h + 11) % 12) + 1}:${String(minute % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
export const closedDayNames = (h: SalonHours) => h.closedDays.map((d) => DAYS[d]);
export const visitTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const hourText = (iso: string, lang = "en-IN") => new Date(iso).toLocaleString(lang, { hour: "numeric", minute: "2-digit", ...(lang === "hi-IN" ? { dayPeriod: "short" as const } : {}), timeZone: "Asia/Kolkata" });
/** "Tue, 5 Jan, 4:00 pm – 6:00 pm", or one exact time. */
export const visitSpan = (r: { wantedAt: string; wantedUntil: string | null }) => visitTime(r.wantedAt) + (r.wantedUntil ? ` – ${hourText(r.wantedUntil)}` : "");
/** "मंगलवार, 5 जनवरी, शाम 4:00 बजे से शाम 6:00 बजे के बीच" */
export const spokenSpan = (r: { wantedAt: string; wantedUntil: string | null }) => (r.wantedUntil ? `${spokenTime(r.wantedAt)} से ${hourText(r.wantedUntil, "hi-IN")} के बीच` : spokenTime(r.wantedAt));
export const rupees = (n: number, from = false) => `${from ? "from " : ""}₹${n.toLocaleString("en-IN")}`;
/** The salon on Google Maps, with its photos. */
export const photosUrl = (x: { name: string; addressLine: string | null; city: string | null }) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([x.name, x.addressLine ?? x.city].filter(Boolean).join(", "))}`;
/** Opens the way to the salon in the customer's own Google Maps, from where they are. */
export const directionsUrl = (x: { name: string; addressLine: string | null; city: string | null; lat: number | null; lng: number | null }) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(x.lat !== null && x.lng !== null ? `${x.lat},${x.lng}` : [x.name, x.addressLine ?? x.city].filter(Boolean).join(", "))}`;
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
  ASKING: { label: "Waiting for confirmation", tone: "wait", help: "" },
  OTHER_TIME: { label: "Another time offered", tone: "wait", help: "" },
  CONFIRMED: { label: "Confirmed", tone: "ok", help: "You pay at the salon." },
  DECLINED: { label: "Not available", tone: "off", help: "Please choose another salon." },
  NO_REPLY: { label: "Not available", tone: "off", help: "Please choose another salon." },
  CANCELLED: { label: "Cancelled", tone: "off", help: "" },
};
/** Address, sector and city, without repeating what the address already says. */
export const placeText = (x: { addressLine: string | null; locality: string | null; city: string | null }) => {
  const flat = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
  const line = flat(x.addressLine ?? "");
  return [x.addressLine, ...[x.locality, x.city].filter((v) => v && !(flat(v) && line.includes(flat(v))))].filter(Boolean).join(", ");
};
