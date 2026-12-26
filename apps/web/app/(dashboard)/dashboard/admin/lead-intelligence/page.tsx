import { Suspense } from "react";
import { LeadIntelligence } from "../../../../../components/admin/lead-intel/LeadIntelligence";

export default function LeadIntelligencePage() {
  return (
    <Suspense fallback={null}>
      <LeadIntelligence />
    </Suspense>
  );
}
