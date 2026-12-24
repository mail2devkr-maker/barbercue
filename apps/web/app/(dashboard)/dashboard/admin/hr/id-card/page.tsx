import styles from "../../admin.module.css";
import EmployeeIdCardGenerator from "../EmployeeIdCardGenerator";

export default function AdminEmployeeIdCardPage() {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>FastQue HR</p>
          <h1>Company ID card</h1>
          <p>Create the official FastQue ID card for a registered employee.</p>
        </div>
      </header>
      <EmployeeIdCardGenerator />
    </main>
  );
}
