"use client";

import { MyProfileCard } from "../../../../../../components/profile/MyProfileCard";
import styles from "../../../../../../components/dashboard/dashboard.module.css";

/** My Profile for the owner or staff member who is signed in (name, gender, contact email, address, picture). */
export default function DashboardMyProfilePage() {
  return (
    <main className={styles.page}>
      <h1 className={styles.pageTitle}>My Profile</h1>
      <p className={styles.pageSubtitle}>Your own details. Customers and other staff do not see your address or contact email.</p>
      <MyProfileCard />
    </main>
  );
}
