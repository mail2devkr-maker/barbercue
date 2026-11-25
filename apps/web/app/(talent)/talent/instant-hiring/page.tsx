import type { Metadata } from "next";
import { InstantHome } from "../../../../components/talent/Instant";

export const metadata: Metadata = { title: "Instant hiring", robots: { index: false, follow: false } };

export default function Page() {
  return <InstantHome />;
}
