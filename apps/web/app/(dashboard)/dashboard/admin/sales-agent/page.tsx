import { Suspense } from "react";
import { SalesAgent } from "../../../../../components/admin/sales-agent/SalesAgent";

export default function SalesAgentPage() {
  return (
    <Suspense fallback={null}>
      <SalesAgent />
    </Suspense>
  );
}
