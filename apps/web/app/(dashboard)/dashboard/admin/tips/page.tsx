import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AdminTips } from "../../../../../components/tips/AdminTips";
import { tipsLinksEnabled } from "../../../../../lib/dashboard-flags";

export default function AdminTipsPage() {
  if (!tipsLinksEnabled()) notFound();
  return (
    <Suspense fallback={null}>
      <AdminTips />
    </Suspense>
  );
}
