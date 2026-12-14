import type { Metadata } from "next";
import { TalentSignedIn } from "../../../../../components/talent/TalentSignedIn";
import { Resume } from "../../../../../components/talent/TalentMe";

export const metadata: Metadata = { title: "Résumé", robots: { index: false, follow: false } };

export default function Page() {
  return <TalentSignedIn><Resume /></TalentSignedIn>;
}
