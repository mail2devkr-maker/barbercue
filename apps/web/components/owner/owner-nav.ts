import type { CapabilityMap, FeatureKey } from "../../lib/capabilities";
import { isUsable } from "../../lib/capabilities";
import { conciergeEnabled, connectLinksEnabledFlag, homeServicesLinksEnabled, marketplacePublicLinksEnabled, tipsLinksEnabled } from "../../lib/dashboard-flags";
import type { IconName } from "./icons";
import { talentLinksEnabled } from "../../lib/dashboard-flags";

// The ONE definition of the owner/staff dashboard's navigation. The sidebar, the icon rail, the
// mobile bottom bar and the global search all read this list, so a menu entry can never exist in one
// place and be missing (or dead) in another. Every `path` MUST be a real page - a test walks the app
// directory and fails if one is not (see owner-nav.test.jsx) - and an item whose feature FastQue does
// not have (inventory, payroll, ...) is deliberately not listed at all rather than shown disabled.

export type NavGroupId = "HOME" | "OPERATIONS" | "TEAM" | "HIRE" | "BUSINESS" | "SHOP" | "OTHER";
export type NavAudience = "owner" | "staff" | "both";
export type NavBadge = "waiting" | "inService" | "unread";

export interface NavItem {
  id: string;
  label: string;
  icon: IconName;
  group: NavGroupId;
  audience: NavAudience;
  /** Path under /dashboard/salons/:salonId ("" = the overview). Absent for site-level links. */
  path?: string;
  /** Query string that selects a view within the page (kept separate so "active" can ignore it). */
  query?: string;
  /** A site-level route outside the salon (Help). */
  href?: string;
  /** Open `href` in a new tab so the dashboard (and its session) stays exactly where it was. */
  newTab?: boolean;
  badge?: NavBadge;
  /** Listed only when the server says this feature is usable for the shop (see lib/capabilities.ts). */
  requiresFeature?: FeatureKey;
  /** Short description used by global search ("Open Analytics..."). */
  keywords?: string[];
}

export const NAV_GROUPS: ReadonlyArray<{ id: NavGroupId; label: string; icon: IconName }> = [
  { id: "HOME", label: "Home", icon: "home" },
  { id: "OPERATIONS", label: "Operations", icon: "queue" },
  { id: "TEAM", label: "Team", icon: "team" },
  ...(talentLinksEnabled() ? [{ id: "HIRE" as const, label: "Hire Staff", icon: "users" as const }] : []),
  { id: "BUSINESS", label: "Business", icon: "chart" },
  { id: "SHOP", label: "Shop", icon: "store" },
  { id: "OTHER", label: "More", icon: "help" },
];

export const NAV_ITEMS: ReadonlyArray<NavItem> = [
  { id: "overview", label: "Dashboard", icon: "home", group: "HOME", audience: "both", path: "", keywords: ["overview", "home", "my day"] },

  { id: "queue", label: "Live Queue", icon: "queue", group: "OPERATIONS", audience: "both", path: "queue", query: "view=waiting", badge: "waiting", keywords: ["waiting", "tokens"] },
  { id: "in-service", label: "In Service", icon: "scissors", group: "OPERATIONS", audience: "both", path: "queue", query: "view=in-service", badge: "inService", keywords: ["seated", "chairs"] },
  { id: "bookings", label: "Bookings", icon: "calendar", group: "OPERATIONS", audience: "owner", path: "bookings", keywords: ["appointments", "cancel"] },
  { id: "calendar", label: "Calendar", icon: "calendarGrid", group: "OPERATIONS", audience: "owner", path: "schedule", keywords: ["schedule", "day"] },
  { id: "customers", label: "Customers", icon: "users", group: "OPERATIONS", audience: "owner", path: "customers", keywords: ["clients", "dues"] },
  // FastQue Connect: booking chat. Staff see it too; the API only opens it for staff with a Connect grant.
  ...(connectLinksEnabledFlag()
    ? [{ id: "connect", label: "FastQue Connect", icon: "chat", group: "OPERATIONS", audience: "both", path: "connect", keywords: ["messages", "chat", "inbox", "whatsapp"] } satisfies NavItem]
    : []),
  // FastQue AI Concierge: website chat, WhatsApp, live inbox and its numbers. Owners only.
  ...(conciergeEnabled()
    ? [{ id: "concierge", label: "AI Concierge", icon: "chat", group: "OPERATIONS", audience: "owner", path: "concierge", keywords: ["whatsapp", "chatbot", "assistant", "ai", "inbox"] } satisfies NavItem]
    : []),
  // Connect Recruitment: hiring over Connect. Owners only; the API also allows Connect managers.
  ...(connectLinksEnabledFlag() && process.env.NEXT_PUBLIC_CONNECT_RECRUITMENT_ENABLED === "true"
    ? [{ id: "hiring", label: "Hiring", icon: "chat", group: "OPERATIONS", audience: "owner", path: "hiring", keywords: ["jobs", "recruit", "staff", "shift", "hire"] } satisfies NavItem]
    : []),

  // FastQue Home: listed once the website switch is on (the page itself always opens for existing bookings).
  ...(homeServicesLinksEnabled()
    ? [{ id: "home-services", label: "Home Services", icon: "home", group: "OPERATIONS", audience: "owner", path: "home-services", keywords: ["doorstep", "home visit", "at home"] } satisfies NavItem]
    : []),

  { id: "staff", label: "Staff / Barbers", icon: "team", group: "TEAM", audience: "owner", path: "staff", keywords: ["barbers", "invite", "access"] },
  { id: "staff-schedule", label: "Staff Schedule", icon: "clock", group: "TEAM", audience: "owner", path: "team", query: "tab=schedule", keywords: ["working hours", "shifts"] },
  { id: "staff-performance", label: "Staff Performance", icon: "trend", group: "TEAM", audience: "owner", path: "team", query: "tab=performance", keywords: ["productivity"] },

  // Digital tips: the staff member's own tips, and the salon's totals and switches (docs/tips/).
  ...(tipsLinksEnabled()
    ? [
        { id: "my-tips", label: "My Tips", icon: "rupee", group: "TEAM", audience: "staff", path: "my-tips", keywords: ["tips", "earnings", "upi", "statement"] } satisfies NavItem,
        { id: "tips", label: "Digital Tips", icon: "rupee", group: "TEAM", audience: "owner", path: "tips", keywords: ["tip", "staff tips", "qr"] } satisfies NavItem,
      ]
    : []),

  ...(talentLinksEnabled()
    ? [{ id: "hire-staff", label: "Hire Staff", icon: "users" as const, group: "HIRE" as const, audience: "owner" as const, path: "hire-staff", keywords: ["recruit", "jobs", "vacancy", "talent", "candidates"] }]
    : []),

  { id: "analytics", label: "Analytics", icon: "chart", group: "BUSINESS", audience: "owner", path: "analytics", keywords: ["reports", "peak hours"] },
  { id: "revenue", label: "Revenue", icon: "rupee", group: "BUSINESS", audience: "owner", path: "revenue", keywords: ["income", "sales"] },
  { id: "assistant", label: "Quick Insights", icon: "chart", group: "BUSINESS", audience: "owner", path: "assistant", requiresFeature: "ownerAssistant", keywords: ["ask", "question", "today", "summary", "how many"] },
  { id: "marketing", label: "Marketing", icon: "arrowUpRight", group: "BUSINESS", audience: "owner", path: "marketing", keywords: ["share", "whatsapp", "qr", "link", "poster", "promote"] },
  { id: "booking-sources", label: "Booking Sources", icon: "trend", group: "BUSINESS", audience: "owner", path: "booking-sources", keywords: ["campaign", "facebook", "instagram", "where bookings come from"] },
  { id: "offers", label: "Offers", icon: "tag", group: "BUSINESS", audience: "owner", path: "offers", requiresFeature: "offers", keywords: ["discount", "promotion", "daily deal", "festival", "coupon"] },
  { id: "packages", label: "Packages", icon: "tag", group: "BUSINESS", audience: "owner", path: "packages", keywords: ["bundle", "prepaid", "membership", "sell visits"] },
  { id: "contacts-check", label: "Contact List Check", icon: "phone", group: "BUSINESS", audience: "owner", path: "contacts", keywords: ["import", "invite", "phone numbers", "consent"] },
  { id: "payments", label: "Payments", icon: "card", group: "BUSINESS", audience: "owner", path: "payments", keywords: ["received", "refunds"] },
  { id: "subscription", label: "Subscription", icon: "card", group: "BUSINESS", audience: "owner", path: "subscription", keywords: ["plan", "trial", "renew", "pack", "fastque fee"] },
  { id: "invoices", label: "Billing / Invoices", icon: "receipt", group: "BUSINESS", audience: "owner", path: "invoices", keywords: ["invoice", "gst", "pdf"] },
  { id: "cancellations", label: "Cancellations", icon: "alert", group: "BUSINESS", audience: "owner", path: "cancellations", keywords: ["cancelled", "reasons"] },
  { id: "reviews", label: "Reviews", icon: "star", group: "BUSINESS", audience: "owner", path: "reviews", keywords: ["ratings", "feedback"] },

  { id: "services", label: "Services", icon: "tag", group: "SHOP", audience: "owner", path: "services", keywords: ["prices", "menu"] },
  { id: "photos-videos", label: "Photos & Videos", icon: "image", group: "SHOP", audience: "owner", path: "photos-videos", keywords: ["pictures", "gallery", "cover photo", "video", "upload"] },
  { id: "settings", label: "Shop Settings", icon: "settings", group: "SHOP", audience: "owner", path: "settings", keywords: ["profile", "timezone"] },
  { id: "demo-data", label: "Demo Data", icon: "eye", group: "SHOP", audience: "owner", path: "demo", requiresFeature: "demoData", keywords: ["sample data", "try", "practice"] },
  { id: "location", label: "Shop Location", icon: "store", group: "SHOP", audience: "owner", path: "location", keywords: ["map", "address", "coordinates", "gps", "pin"] },
  { id: "inventory", label: "Inventory", icon: "tag", group: "SHOP", audience: "owner", path: "inventory", keywords: ["stock", "products", "suppliers", "purchases", "low stock"] },
  // Marketplace: hidden outside the admin portal until the website switch is on (the pages keep working).
  ...(marketplacePublicLinksEnabled() ? [{ id: "sell", label: "Sell on FastQue", icon: "store", group: "SHOP", audience: "owner", path: "sell", keywords: ["online", "marketplace", "orders", "sell products", "e-commerce"] } satisfies NavItem] : []),
  ...(marketplacePublicLinksEnabled() ? [{ id: "glow-shop", label: "✨ Marketplace", icon: "arrowUpRight", group: "SHOP", audience: "both", href: "/shop", newTab: true, keywords: ["shop", "shopping", "buy products", "marketplace"] } satisfies NavItem] : []),
  { id: "hours", label: "Working Hours", icon: "clock", group: "SHOP", audience: "owner", path: "hours", keywords: ["opening", "closing"] },
  { id: "chairs", label: "Chairs", icon: "chair", group: "SHOP", audience: "owner", path: "chairs", keywords: ["seats"] },
  { id: "payment-qr", label: "Payment QR", icon: "qr", group: "SHOP", audience: "owner", path: "payment-qr", keywords: ["upi", "scan"] },
  { id: "notifications", label: "Notifications", icon: "bell", group: "SHOP", audience: "both", path: "notifications", badge: "unread", keywords: ["alerts", "inbox"] },

  // Help is a public page, so it opens in a NEW tab: ordinary dashboard navigation never leaves the
  // signed-in owner area. (There is deliberately no "Account settings" link into /account: that area
  // is the customer's, gated to customer accounts, and would bounce an owner to the customer login.)
  { id: "my-profile", label: "My Profile", icon: "users", group: "OTHER", audience: "both", path: "my-profile", keywords: ["profile", "name", "photo", "picture", "address", "gender", "email"] },
  { id: "help", label: "Help & Support", icon: "help", group: "OTHER", audience: "both", href: "/contact-us", newTab: true, keywords: ["contact", "faq"] },
  { id: "report-problem", label: "Issue DropBox", icon: "help", group: "OTHER", audience: "both", href: "/issue-dropbox", newTab: true, keywords: ["bug", "issue", "problem", "screenshot", "report", "dropbox"] },
];

/** Items a given kind of user may see (presentation only - every API re-checks on the server). */
export function navItemsFor(kind: "owner" | "staff", features: CapabilityMap = {}): NavItem[] {
  return NAV_ITEMS.filter(
    (item) => (item.audience === "both" || item.audience === kind) && (!item.requiresFeature || isUsable(features, item.requiresFeature)),
  );
}

export function hrefFor(item: NavItem, salonId: string): string {
  if (item.href) return item.href;
  const base = `/dashboard/salons/${salonId}${item.path ? `/${item.path}` : ""}`;
  return item.query ? `${base}?${item.query}` : base;
}

/** Which item is "current" for a pathname + query string. A page shared by several items (the queue
 * console, the team page) is disambiguated by its `view`/`tab` query, never by guessing. */
export function activeItemId(pathname: string, search: string, salonId: string, items: ReadonlyArray<NavItem>): string | null {
  const prefix = `/dashboard/salons/${salonId}`;
  if (!pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length).replace(/^\/+|\/+$/g, "");
  const first = rest.split("/")[0] ?? "";
  const params = new URLSearchParams(search);
  const candidates = items.filter((item) => item.path !== undefined && item.path === first);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0].id;
  const wanted = candidates.find((item) => {
    if (!item.query) return false;
    const [key, value] = item.query.split("=");
    return params.get(key) === value;
  });
  return (wanted ?? candidates[0]).id;
}

/** Real pages that have no menu entry of their own, or whose entry is hidden by a switch while the page
 * keeps working. They still belong to a section, so the sidebar never falls back to the wrong one. */
const UNLISTED_PAGE_GROUPS: Readonly<Record<string, NavGroupId>> = {
  photos: "SHOP",
  verification: "SHOP",
  sell: "SHOP",
  connect: "OPERATIONS",
  concierge: "OPERATIONS",
  hiring: "OPERATIONS",
  "home-services": "OPERATIONS",
  "hire-staff": "TEAM",
  "my-tips": "TEAM",
  tips: "TEAM",
};

/** The section a URL belongs to: what the icon rail highlights and the only section the sidebar lists. */
export function activeGroupId(pathname: string, search: string, salonId: string): NavGroupId {
  const id = activeItemId(pathname, search, salonId, NAV_ITEMS);
  const item = NAV_ITEMS.find((i) => i.id === id);
  if (item) return item.group;
  const prefix = `/dashboard/salons/${salonId}/`;
  const first = pathname.startsWith(prefix) ? pathname.slice(prefix.length).split("/")[0] : "";
  return UNLISTED_PAGE_GROUPS[first] ?? "HOME";
}

/** Where the icon rail goes for a section: its first page inside the dashboard, never a public page. */
export function groupHomeItem(items: ReadonlyArray<NavItem>, group: NavGroupId): NavItem | undefined {
  return items.find((i) => i.group === group && i.path !== undefined);
}
