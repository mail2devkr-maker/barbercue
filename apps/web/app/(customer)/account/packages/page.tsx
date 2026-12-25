"use client";

import { MyPackages } from "../../../../components/packages/MyPackages";
import styles from "../../../../components/customer-dashboard/dash.module.css";

export default function MyPackagesPage() {
  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.title}>My Packages</h1>
          <p className={styles.sub}>Packages you bought at a shop, and what is left in them.</p>
        </div>
      </div>
      <MyPackages />
    </div>
  );
}
