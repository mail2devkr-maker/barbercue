import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { talentLinksEnabled } from "../../lib/dashboard-flags";
import { CustomerShell } from "../../components/layout/CustomerShell";

export const metadata: Metadata = {
  title: { default: "FastQue Talent: salon jobs and salon staff", template: "%s | FastQue Talent" },
  description: "Salon and beauty jobs across India, and professionals who chose to be found. Free for professionals.",
};

export default function TalentLayout({ children }: { children: ReactNode }) {
  // Dark launch: a real 404 until the website flag is on, like FastQue Work.
  if (!talentLinksEnabled()) notFound();
  return <CustomerShell><Suspense>{children}</Suspense></CustomerShell>;
}
