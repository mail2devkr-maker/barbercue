import type { Metadata } from "next";
import { ProfessionalsSearch } from "../../../../components/talent/TalentPublicPages";

export const metadata: Metadata = { title: "Beauty professionals" };

export default function Page() {
  return <ProfessionalsSearch />;
}
