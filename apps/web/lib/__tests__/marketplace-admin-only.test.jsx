// Owner decision (6 Dec 2026): Marketplace keeps working, but outside the admin portal nothing links
// to it and search engines are asked not to index it, until NEXT_PUBLIC_MARKETPLACE_PUBLIC_LINKS=true.
import fs from "node:fs";
import path from "node:path";
import { marketplacePublicLinksEnabled } from "../dashboard-flags";
import { NAV_ITEMS } from "../../components/owner/owner-nav";
import { ADMIN_NAV_ITEMS } from "../../components/admin/shell/admin-nav";

const WEB = path.join(__dirname, "..", "..");
const read = (p) => fs.readFileSync(path.join(WEB, p), "utf8");

describe("Marketplace is admin-only by default", () => {
  it("is off unless the switch is exactly 'true'", () => {
    expect(marketplacePublicLinksEnabled(undefined)).toBe(false);
    expect(marketplacePublicLinksEnabled("1")).toBe(false);
    expect(marketplacePublicLinksEnabled("true")).toBe(true);
  });

  it("is not in the owner/staff menu", () => {
    const ids = NAV_ITEMS.map((i) => i.id);
    expect(ids).not.toContain("sell");
    expect(ids).not.toContain("glow-shop");
    expect(NAV_ITEMS.some((i) => i.href === "/shop")).toBe(false);
  });

  it("stays in the admin portal", () => {
    expect(ADMIN_NAV_ITEMS.some((i) => i.href === "/dashboard/admin/marketplace")).toBe(true);
  });

  it("gates every public entry point and keeps the pages themselves working", () => {
    const home = read("app/(public)/page.tsx");
    expect(home.match(/href="\/shop"/g)).toHaveLength(2);
    expect(home).toMatch(/\{shopLinks && \(\s*<Link href="\/shop"/);
    expect(home).toMatch(/\{shopLinks && <Link href="\/shop"/);
    expect(read("components/layout/SiteFooter.tsx")).toMatch(/marketplacePublicLinksEnabled\(\) && <Link href="\/shop">/);
    expect(read("components/customer-dashboard/DashboardShell.tsx")).not.toMatch(/^\s*\{ href: "\/account\/shop"/m);
    expect(read("app/sitemap.ts")).toMatch(/if \(marketplacePublicLinksEnabled\(\)\) try \{/);
    expect(read("app/(public)/shop/layout.tsx")).toMatch(/robots: \{ index: false, follow: false \}/);
    expect(read("app/(public)/shop/layout.tsx")).not.toMatch(/notFound/);
  });
});
