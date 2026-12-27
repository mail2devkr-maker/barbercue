import { Suspense } from "react";
import { MarketingAgent } from "../../../../../components/admin/marketing-agent/MarketingAgent";

export default function MarketingAgentPage() {
  return (
    <Suspense fallback={null}>
      <MarketingAgent />
    </Suspense>
  );
}
