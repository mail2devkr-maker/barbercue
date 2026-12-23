"use client";

import { use } from "react";
import { Role } from "@barbercue/shared";
import { RequireRole } from "../../../../../../components/auth/RequireRole";
import { SetupNavigation } from "../../../../../../components/dashboard/SetupNavigation";
import { ShopPhotoManager } from "../../../../../../components/dashboard/ShopPhotoManager";
import styles from "../../../../../../components/dashboard/dashboard.module.css";

/** Setup step 3: the shared photo manager between the wizard's own navigation. */
export default function DashboardPhotosPage({
  params,
}: {
  params: Promise<{ salonId: string }>;
}) {
  const { salonId } = use(params);

  return (
    <RequireRole roles={[Role.SALON_OWNER, Role.PLATFORM_ADMIN, Role.CO_FOUNDER]} redirectTo="/dashboard/salons">
    <main className={styles.page}>
      <h1 className={styles.pageTitle}>Photos</h1>
      <p className={styles.pageSubtitle}>
        Your cover photo is what customers see first when they find you. Photos are optional
        during setup.
      </p>
      <SetupNavigation salonId={salonId} currentStep="photos" section="steps" />
      <ShopPhotoManager salonId={salonId} />
      <SetupNavigation
        salonId={salonId}
        currentStep="photos"
        section="actions"
        nextAction={{ kind: "link", href: `/dashboard/salons/${salonId}/staff`, label: "Next →" }}
      />
    </main>
    </RequireRole>
  );
}
