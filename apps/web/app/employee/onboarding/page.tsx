"use client";

import Link from "next/link";
import { CrmShell } from "../../../components/crm/CrmShell";
import { EmployeeOnboardingTab } from "../../../components/onboarding/EmployeeOnboardingTab";
import s from "../../../components/crm/crm.module.css";

export default function EmployeeOnboardingListPage() {
  return (
    <CrmShell
      title="Salon onboarding"
      sub="Drafts, submissions and approvals. A salon goes live only after admin approval."
      actions={<Link href="/employee/onboarding/new" className={`${s.btn} ${s.btnPrimary}`}>+ Onboard a salon</Link>}
    >
      {/* The portal is dark in every theme, so its text keeps the colours made for a dark page. */}
      <div data-keep-colors="">
        <EmployeeOnboardingTab />
      </div>
    </CrmShell>
  );
}
