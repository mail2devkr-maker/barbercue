import type { Metadata } from "next";
import { FeedbackLinkPage } from "../../../../components/queue/FeedbackLinkPage";

// Opened from a shop's own message about one visit; never something to index.
export const metadata: Metadata = { title: "Rate your visit", robots: { index: false, follow: false } };

export default async function FeedbackPage({ params }: { params: Promise<{ visitId: string }> }) {
  const { visitId } = await params;
  return <FeedbackLinkPage entryId={visitId} />;
}
