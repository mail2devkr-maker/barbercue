import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import styles from "../../../components/discovery/seo-guides.module.css";
import { SalonEnquiryForm } from "../../../components/discovery/SalonEnquiryForm";
import { salonEnquiryEnabled } from "../../../lib/dashboard-flags";

export const metadata: Metadata = {
  title: "Talk to FastQue about your salon",
  description: "Leave your number and FastQue calls you about bookings, Live Queue and managing your salon.",
  robots: { index: false },
};

export default function SalonEnquiryPage() {
  if (!salonEnquiryEnabled()) notFound();
  return (
    <main className={styles.page}>
      <header>
        <p className={styles.eyebrow}>For salon, barbershop &amp; parlour owners</p>
        <h1>Talk to FastQue about your salon</h1>
        <p className={styles.lead}>Leave your number and our team calls you. You can also <Link href="/owner/register">register your shop yourself</Link>.</p>
      </header>
      <SalonEnquiryForm />
    </main>
  );
}
