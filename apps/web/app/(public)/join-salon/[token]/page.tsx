import type { Metadata } from "next";
import { notFound } from "next/navigation";
import styles from "../../../../components/discovery/seo-guides.module.css";
import { JoinSalon } from "../../../../components/discovery/JoinSalon";
import { salesAgentEnabled } from "../../../../lib/dashboard-flags";

// A personal link: never indexed, and the address is not passed on to other sites.
export const metadata: Metadata = { title: "Join FastQue", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function JoinSalonPage({ params }: { params: Promise<{ token: string }> }) {
  if (!salesAgentEnabled()) notFound();
  const { token } = await params;
  return (
    <main className={styles.page}>
      <JoinSalon token={token} />
    </main>
  );
}
