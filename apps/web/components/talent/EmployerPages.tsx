"use client";

import { useAuth } from "../../lib/auth-context";
import { EmployersHome, EmployerWorkspace } from "./EmployerWorkspace";
import { TalentPage } from "./TalentUi";
import { TalentSignedIn } from "./TalentSignedIn";

export function EmployersPage() {
  const { status } = useAuth();
  return <TalentPage><EmployersHome signedIn={status === "authenticated"} /></TalentPage>;
}
export function EmployerPage({ employerId }: { employerId: string }) {
  return <TalentSignedIn><TalentPage><EmployerWorkspace employerId={employerId} /></TalentPage></TalentSignedIn>;
}
