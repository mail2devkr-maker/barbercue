import styles from "../../admin.module.css";
import OfferLetterGenerator from "../OfferLetterGenerator";

export default function AdminOfferLetterPage() {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>FastQue HR</p>
          <h1>Offer letter</h1>
          <p>Create a branded FastQue offer letter from a candidate resume.</p>
        </div>
      </header>
      <OfferLetterGenerator />
    </main>
  );
}
