import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TipLinkPage } from "../../../components/tips/TipLinkPage";
import { tipsLinksEnabled } from "../../../lib/dashboard-flags";

// Opened from the QR code on one invoice; never something to index, and nothing about it leaves the site.
export const metadata: Metadata = { title: "Tip your stylist", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function TipPage() {
  if (!tipsLinksEnabled()) notFound();
  return <TipLinkPage />;
}
