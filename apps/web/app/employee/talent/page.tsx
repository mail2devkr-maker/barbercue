"use client";

import { CrmShell } from "../../../components/crm/CrmShell";
import { FieldDesk } from "../../../components/talent/Trust";
import { talentLinksEnabled } from "../../../lib/dashboard-flags";

export default function EmployeeTalentPage() {
  return (
    <CrmShell title="Talent registrations" sub="Register salon professionals and businesses for FastQue Talent. They confirm it themselves.">
      {talentLinksEnabled() ? <FieldDesk /> : <p>FastQue Talent is not switched on.</p>}
    </CrmShell>
  );
}
