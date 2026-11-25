import type { Metadata } from "next";
import { Landing } from "../../../components/talent/TalentPublicPages";

export const metadata: Metadata = { title: "Salon jobs and salon staff" };

export default function Page() {
  return <Landing />;
}
