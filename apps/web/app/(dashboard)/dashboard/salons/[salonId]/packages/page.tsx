"use client";

import { use } from "react";
import { PACKAGE_VALID_MONTHS } from "@barbercue/shared";
import { OwnerOnly } from "../../../../../../components/owner/OwnerOnly";
import { OwnerPackages } from "../../../../../../components/packages/OwnerPackages";
import styles from "../../../../../../components/dashboard/dashboard.module.css";

export default function DashboardPackagesPage({ params }: { params: Promise<{ salonId: string }> }) {
  const { salonId } = use(params);
  return (
    <OwnerOnly>
      <main className={styles.page}>
        <h1 className={styles.pageTitle}>Packages</h1>
        <p className={styles.pageSubtitle}>Sell several visits for one price. The customer pays you at the shop and uses the services one by one.</p>
        <ul className={styles.pageSubtitle} style={{ margin: "8px 0", paddingLeft: 20 }}>
          <li>{`Each package is valid for ${PACKAGE_VALID_MONTHS} months from the day you sell it.`}</li>
          <li>If the customer leaves early, you pay back what was paid minus the used services at full price.</li>
          <li>The money goes straight to you. FastQue does not collect it.</li>
        </ul>
        <OwnerPackages key={salonId} salonId={salonId} />
      </main>
    </OwnerOnly>
  );
}
