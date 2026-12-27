"use client";

import { CrmShell } from "../../../components/crm/CrmShell";
import { SalesVisits } from "../../../components/crm/SalesVisits";

export default function EmployeeSalesVisitsPage() {
  return (
    <CrmShell title="AI sales visits" sub="Owners who agreed to meet you after talking to the AI Sales Agent. Read the briefing before you go.">
      <SalesVisits />
    </CrmShell>
  );
}
