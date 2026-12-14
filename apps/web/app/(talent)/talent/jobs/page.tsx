import type { Metadata } from "next";
import { JobsSearch } from "../../../../components/talent/TalentPublicPages";

export const metadata: Metadata = { title: "Salon jobs" };

export default function Page() {
  return <JobsSearch />;
}
