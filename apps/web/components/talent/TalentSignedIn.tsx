"use client";

import type { ReactNode } from "react";
import { RequireRole } from "../auth/RequireRole";

/** Any signed-in account may have a Talent profile, so no role is required. */
export function TalentSignedIn({ children }: { children: ReactNode }) {
  return <RequireRole redirectTo="/login">{children}</RequireRole>;
}
