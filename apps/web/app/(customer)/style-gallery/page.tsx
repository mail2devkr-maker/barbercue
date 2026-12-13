import Link from "next/link";
import { GalleryTryOn } from "../../../components/style-advisor/GalleryTryOn";
import styles from "../../../components/style-advisor/style-advisor.module.css";

// AI Style Gallery (9 Dec, owner request): its own page, separate from the AI Style Advisor.
// Pick a ready look and AI puts exactly that look on your own photo.
export default function StyleGalleryPage() {
  return (
    <main className={styles.page}>
      <h1 className={styles.pageTitle}>AI Style Gallery</h1>
      <p className={styles.pageSubtitle}>
        Pick a look you like and AI puts it on your own photo. Not sure what suits you? Let the{" "}
        <Link href="/style-advisor">AI Style Advisor</Link> suggest 3 looks.
      </p>
      <GalleryTryOn />
    </main>
  );
}
