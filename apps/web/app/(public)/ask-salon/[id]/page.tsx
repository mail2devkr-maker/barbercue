import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AskSalon } from "../../../../components/salon-requests/AskSalon";
import { salonRequestsEnabled } from "../../../../lib/dashboard-flags";

// Not for search engines: these salons have not joined FastQue.
export const metadata: Metadata = { title: "Ask a salon for a time", robots: { index: false, follow: false } };

export default async function AskSalonPage({ params }: { params: Promise<{ id: string }> }) {
  if (!salonRequestsEnabled()) notFound();
  return <AskSalon id={(await params).id} />;
}
