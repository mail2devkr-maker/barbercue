import { SubscriptionPanel } from "../../../../../../components/owner/SubscriptionPanel";

export default async function SubscriptionPage({ params }: { params: Promise<{ salonId: string }> }) {
  const { salonId } = await params;
  return <SubscriptionPanel salonId={salonId} />;
}
