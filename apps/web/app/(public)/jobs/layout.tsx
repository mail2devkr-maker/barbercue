import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { CustomerShell } from "../../../components/layout/CustomerShell";

export const metadata: Metadata = {
  title: { default: "Salon jobs and shifts", template: "%s | FastQue Jobs" },
  description: "Find salon jobs and shifts near you and message the owner directly on FastQue.",
};

export default function JobsLayout({ children }: { children: ReactNode }) {
  // Dark launch: a real 404 until FastQue Connect and Connect Recruitment are switched on.
  if (process.env.NEXT_PUBLIC_FASTQUE_CONNECT_ENABLED !== "true" || process.env.NEXT_PUBLIC_CONNECT_RECRUITMENT_ENABLED !== "true") notFound();
  return <CustomerShell>{children}</CustomerShell>;
}
