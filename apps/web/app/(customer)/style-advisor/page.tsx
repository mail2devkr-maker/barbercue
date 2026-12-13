import Link from "next/link";
import { StyleAdvisorFlow } from "../../../components/style-advisor/StyleAdvisorFlow";
import styles from "../../../components/style-advisor/style-advisor.module.css";

// AI Style Advisor (9 Dec, owner request): only the Advisor here. Ready looks live on their own
// page, /style-gallery. Auth gating (RequireRole) and the CustomerShell live in layout.tsx.
export default function StyleAdvisorPage() {
  return (
    <main className={styles.page}>
      <h1 className={styles.pageTitle}>AI Style Advisor</h1>
      <p className={styles.pageSubtitle}>
        Upload your photo and AI shows you with 3 new hairstyles. Like one? Show it to your salon at your next visit.
        Already know the look you want? Pick it in the <Link href="/style-gallery">AI Style Gallery</Link>.
      </p>
      <StyleAdvisorFlow />
    </main>
  );
}
