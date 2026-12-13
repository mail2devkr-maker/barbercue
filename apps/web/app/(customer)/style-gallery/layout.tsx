"use client";

import { Role } from "@barbercue/shared";
import { RequireRole } from "../../../components/auth/RequireRole";
import { CustomerShell } from "../../../components/layout/CustomerShell";

// Same gating as /style-advisor: matches the backend's @Roles(Role.CUSTOMER) on
// POST style-advisor/generate, which the gallery try-on uses.
export default function StyleGalleryLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireRole roles={[Role.CUSTOMER]} redirectTo="/login">
      <CustomerShell>{children}</CustomerShell>
    </RequireRole>
  );
}
