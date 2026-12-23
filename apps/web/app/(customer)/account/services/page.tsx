import type { Metadata } from "next";
import { Suspense } from "react";
import { ServicesClient } from "./ServicesClient";

export const metadata: Metadata = {
  title: "Services",
  robots: { index: false, follow: false },
};

export default function ServicesPage() {
  return (
    <Suspense fallback={null}>
      <ServicesClient />
    </Suspense>
  );
}
