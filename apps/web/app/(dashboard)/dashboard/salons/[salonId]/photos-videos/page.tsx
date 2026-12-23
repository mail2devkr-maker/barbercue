"use client";

import { use } from "react";
import { Role } from "@barbercue/shared";
import { RequireRole } from "../../../../../../components/auth/RequireRole";
import { ShopPhotoManager } from "../../../../../../components/dashboard/ShopPhotoManager";
import { ShopVideoManager } from "../../../../../../components/dashboard/ShopVideoManager";
import styles from "../../../../../../components/dashboard/dashboard.module.css";

/** The owner's everyday page for shop pictures and videos, outside the setup wizard. */
export default function PhotosVideosPage({ params }: { params: Promise<{ salonId: string }> }) {
  const { salonId } = use(params);

  return (
    <RequireRole roles={[Role.SALON_OWNER, Role.PLATFORM_ADMIN, Role.CO_FOUNDER]} redirectTo="/dashboard/salons">
      <main className={styles.page}>
        <h1 className={styles.pageTitle}>Photos &amp; Videos</h1>
        <p className={styles.pageSubtitle}>
          Add and manage your shop&apos;s photos and videos here. Your cover photo is what customers see first when
          they find you.
        </p>
        <ShopVideoManager salonId={salonId} />
        <ShopPhotoManager salonId={salonId} />
      </main>
    </RequireRole>
  );
}
