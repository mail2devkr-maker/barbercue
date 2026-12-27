import { notFound } from "next/navigation";
import { OwnerConcierge } from "../../../../../../components/concierge/OwnerConcierge";
import { conciergeEnabled } from "../../../../../../lib/dashboard-flags";

// The salon owner only. The API checks ownership on every request.
export default async function ConciergePage({ params }: { params: Promise<{ salonId: string }> }) {
  if (!conciergeEnabled()) notFound();
  const { salonId } = await params;
  return <OwnerConcierge salonId={salonId} />;
}
