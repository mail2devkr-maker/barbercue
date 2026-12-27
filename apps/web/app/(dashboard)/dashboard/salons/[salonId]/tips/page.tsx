import { notFound } from "next/navigation";
import { OwnerTips } from "../../../../../../components/tips/OwnerTips";
import { tipsLinksEnabled } from "../../../../../../lib/dashboard-flags";

export default async function Page({ params }: { params: Promise<{ salonId: string }> }) {
  if (!tipsLinksEnabled()) notFound();
  const { salonId } = await params;
  return (
    <main aria-label="Digital tips">
      <OwnerTips salonId={salonId} />
    </main>
  );
}
