import type { AdminDashboardDto, AdminKpiValue, AdminTodayDto, AdminTodayEvent, Role } from "@barbercue/shared";
import { Role as R } from "@barbercue/shared";
import type { IconName } from "../../owner/icons";
import { canOpenAdminPath } from "../../../lib/admin-route-access";
import { growthAiLinksEnabled } from "../../../lib/dashboard-flags";
import { formatCount } from "./format";

/** "+42%" / "+2.8 pp" / "New" - short change for the dashboard cards. `good` says which way is welcome. */
export function shortChange(value: AdminKpiValue, unit: "number" | "points", goodWhen: "up" | "down"): { text: string; direction: "up" | "down" | "flat" | "none"; good: boolean | null } {
  const { current, previous } = value;
  if (current === null || previous === null) return { text: "No comparison", direction: "none", good: null };
  const diff = current - previous;
  if (diff === 0) return { text: "No change", direction: "flat", good: null };
  const direction = diff > 0 ? "up" : "down";
  const sign = diff > 0 ? "+" : "−";
  const good = direction === goodWhen;
  if (unit === "points") return { text: `${sign}${Math.abs(diff).toFixed(1)} pp`, direction, good };
  // No percentage exists against zero: say how many instead.
  if (previous === 0) return { text: `+${formatCount(diff)} (none before)`, direction, good };
  return { text: `${sign}${Math.abs((diff / previous) * 100).toFixed(0)}%`, direction, good };
}

export type OutcomeKey = "completed" | "open" | "cancelled" | "noShow";
export const OUTCOMES: ReadonlyArray<{ key: OutcomeKey; label: string; color: string }> = [
  { key: "completed", label: "Completed", color: "var(--dash-completed)" },
  { key: "open", label: "Booked (open)", color: "var(--dash-booked)" },
  { key: "cancelled", label: "Cancelled", color: "var(--dash-cancelled)" },
  { key: "noShow", label: "No-show", color: "var(--dash-noshow)" },
];

export function outcomeTotal(outcomes: AdminDashboardDto["outcomes"]): number {
  return outcomes.completed + outcomes.open + outcomes.cancelled + outcomes.noShow;
}

export const shareText = (n: number, total: number) => (total === 0 ? "—" : `${((n / total) * 100).toFixed(1)}%`);

const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;
const TODAY: ReadonlyArray<{ key: AdminTodayEvent; one: string; many: string; icon: IconName; tone: string }> = [
  { key: "completed", one: "appointment completed", many: "appointments completed", icon: "checkCircle", tone: "good" },
  { key: "booked", one: "new booking", many: "new bookings", icon: "calendar", tone: "brand" },
  { key: "walkInsServed", one: "walk-in served", many: "walk-ins served", icon: "queue", tone: "info" },
  { key: "cancelled", one: "cancellation", many: "cancellations", icon: "xCircle", tone: "bad" },
  { key: "noShow", one: "no-show", many: "no-shows", icon: "userOff", tone: "warn" },
  { key: "newSalons", one: "new salon onboarded", many: "new salons onboarded", icon: "store", tone: "brand" },
];

/** Today's lines, most recent first; events that have not happened today go last. */
export function todayLines(today: AdminTodayDto) {
  return TODAY.map(({ key, one, many, icon, tone }) => {
    const { count, lastAt } = today.events[key];
    return { key, icon, tone, count, text: plural(count, one, many), lastAt };
  }).sort((a, b) => Date.parse(b.lastAt ?? "1970-01-01") - Date.parse(a.lastAt ?? "1970-01-01"));
}

export function timeAgo(iso: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} hr ago`;
}

export interface QuickAction {
  id: string;
  label: string;
  icon: IconName;
  /** Absent for "Export report", which downloads a file. */
  href?: string;
}

/** Up to four shortcuts this person can really use: no button that would end in "not allowed". */
export function quickActionsFor(roles: Role[], delegated: readonly string[] = []): QuickAction[] {
  const canSell = [R.PLATFORM_ADMIN, R.CO_FOUNDER, R.SALES_ADMIN].some((r) => roles.includes(r));
  const all: Array<QuickAction & { show: boolean }> = [
    { id: "salon", label: "Add salon", icon: "plus", href: "/dashboard/admin/field-crm?tab=leads&new=1", show: canSell },
    { id: "offer", label: "Create offer", icon: "calendar", href: "/dashboard/admin/landing-offers", show: true },
    { id: "campaign", label: "Run campaign", icon: "megaphone", href: "/dashboard/admin/growth?tab=proposals", show: growthAiLinksEnabled() },
    { id: "export", label: "Export report", icon: "download", show: true },
    { id: "bookings", label: "All bookings", icon: "calendar", href: "/dashboard/admin/bookings", show: true },
    { id: "queue", label: "Live queue", icon: "queue", href: "/dashboard/admin/live-queue", show: true },
    { id: "trends", label: "Booking trends", icon: "chart", href: "/dashboard/admin/analytics/chart-builder?preset=bookings", show: true },
  ];
  return all
    .filter((a) => a.show && (!a.href || canOpenAdminPath(roles, a.href.split("?")[0], delegated)))
    .slice(0, 4)
    .map(({ id, label, icon, href }) => ({ id, label, icon, href }));
}

/** "Nitesh" from the profile name, else a readable e-mail name ("nitesh.khare@…"), else nothing. */
export function greetingName(user: { displayName?: string; email?: string | null } | null): string | null {
  const word = user?.displayName?.trim().split(/\s+/)[0] || user?.email?.split("@")[0].split(/[._+\-\d]/)[0];
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : null;
}

export function greetingFor(now: Date): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(now));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}
