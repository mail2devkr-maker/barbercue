import type { Metadata } from "next";
import { PublicProfile } from "../../../../../components/talent/TalentPublicPages";

// Shareable by link, but people are not put into search engines in this phase.
export const metadata: Metadata = { title: "Professional profile", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <PublicProfile slug={(await params).slug} />;
}
