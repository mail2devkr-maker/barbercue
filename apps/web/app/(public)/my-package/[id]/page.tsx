import type { Metadata } from "next";
import { PackageLink } from "../../../../components/packages/PackageLink";

// A private link: never in search results, and never passed on to other sites.
export const metadata: Metadata = { title: "Your package", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function PackageLinkPage({ params }: { params: Promise<{ id: string }> }) {
  return <PackageLink id={(await params).id} />;
}
