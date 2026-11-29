import { Suspense } from "react";
import { OwnerHiring } from "../../../../../../components/connect/recruitment/OwnerHiring";

// Owners and Connect managers. The API re-checks every request.
export default async function HiringPage({ params }: { params: Promise<{ salonId: string }> }) {
  const { salonId } = await params;
  return <Suspense><OwnerHiring salonId={salonId} /></Suspense>;
}
