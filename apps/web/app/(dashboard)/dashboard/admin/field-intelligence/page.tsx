import { Suspense } from "react";
import { notFound } from "next/navigation";
import { FieldIntelligence } from "../../../../../components/admin/field-intel/FieldIntelligence";
import { fieldTrackingEnabled } from "../../../../../lib/dashboard-flags";

export default function FieldIntelligencePage() {
  if (!fieldTrackingEnabled()) notFound();
  return (
    <Suspense fallback={null}>
      <FieldIntelligence />
    </Suspense>
  );
}
