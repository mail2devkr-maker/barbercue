/**
 * Notification deep links are written by the backend once and shared with the mobile app, so a
 * few of them name app screens rather than website pages (owner report, 4 Dec 2026: clicking an
 * "onboarding.submitted" notification opened a 404). This maps every stored link onto the page
 * that actually exists on the website, and always returns a same-site absolute path.
 */
const WEB_ALIASES: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  // Admin onboarding review lives under the dashboard on the website.
  [/^admin\/onboarding\/([^/?#]+)(.*)$/, (m) => `/dashboard/admin/onboarding-review/${m[1]}${m[2]}`],
  [/^admin\/onboarding\/?$/, () => "/dashboard/admin/onboarding-review"],
  // Owner "your salon is live" link -> that salon's dashboard.
  [/^owner\/salons\/([^/?#]+)(.*)$/, (m) => `/dashboard/salons/${m[1]}${m[2]}`],
  // Customer "your turn is near" link: the live queue card sits on the account home.
  [/^queue\/?$/, () => "/account"],
];

export function notificationHref(deepLink: string | null | undefined): string | null {
  if (!deepLink) return null;
  const trimmed = deepLink.trim();
  // Never follow an absolute or protocol-relative URL out of the site.
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null;
  const path = trimmed.replace(/^\/+/, "");
  if (!path) return null;
  for (const [pattern, to] of WEB_ALIASES) {
    const m = path.match(pattern);
    if (m) return to(m);
  }
  return `/${path}`;
}
