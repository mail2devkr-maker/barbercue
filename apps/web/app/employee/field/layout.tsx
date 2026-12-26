import type { ReactNode } from "react";
import { EmployeePortalBar } from "../../../components/crm/EmployeePortalBar";

/** These pages have no CRM sidebar, so the portal logo and controls sit in a bar on top. */
export default function EmployeePageWithBarLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <EmployeePortalBar />
      {children}
    </>
  );
}
