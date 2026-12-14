import type { Metadata } from "next";
import { Attend } from "../../../../components/talent/Instant";
import { TalentSignedIn } from "../../../../components/talent/TalentSignedIn";

export const metadata: Metadata = { title: "Attendance", robots: { index: false, follow: false } };

export default function Page() {
  return <TalentSignedIn><Attend /></TalentSignedIn>;
}
