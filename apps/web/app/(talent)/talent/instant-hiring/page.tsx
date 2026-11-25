import type { Metadata } from "next";
import { InstantSoon } from "../../../../components/talent/TalentPublicPages";

export const metadata: Metadata = { title: "Instant hiring", robots: { index: false, follow: false } };

export default function Page() {
  return <InstantSoon />;
}
