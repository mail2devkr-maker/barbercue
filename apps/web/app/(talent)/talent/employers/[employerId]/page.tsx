import type { Metadata } from "next";
import { EmployerPage } from "../../../../../components/talent/EmployerPages";

export const metadata: Metadata = { title: "Hire staff", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ employerId: string }> }) {
  return <EmployerPage employerId={(await params).employerId} />;
}
