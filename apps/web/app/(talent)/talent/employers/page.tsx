import type { Metadata } from "next";
import { EmployersPage } from "../../../../components/talent/EmployerPages";

export const metadata: Metadata = { title: "Hire salon staff" };

export default function Page() {
  return <EmployersPage />;
}
