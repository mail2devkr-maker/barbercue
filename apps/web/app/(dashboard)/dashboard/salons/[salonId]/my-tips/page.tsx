import { notFound } from "next/navigation";
import { StaffTips } from "../../../../../../components/tips/StaffTips";
import { tipsLinksEnabled } from "../../../../../../lib/dashboard-flags";

export default async function Page({ params }: { params: Promise<{ salonId: string }> }) {
  if (!tipsLinksEnabled()) notFound();
  const { salonId } = await params;
  return (
    <main aria-label="My tips">
      <StaffTips salonId={salonId} />
    </main>
  );
}
