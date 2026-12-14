import type { Metadata } from "next";
import { TalentSignedIn } from "../../../../components/talent/TalentSignedIn";
import { MyTalent } from "../../../../components/talent/TalentMe";

export const metadata: Metadata = { title: "My profile", robots: { index: false, follow: false } };

export default function Page() {
  return <TalentSignedIn><MyTalent /></TalentSignedIn>;
}
