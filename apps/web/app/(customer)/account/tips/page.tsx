import { notFound } from "next/navigation";
import { MyTipsGiven } from "../../../../components/tips/MyTipsGiven";
import { tipsLinksEnabled } from "../../../../lib/dashboard-flags";

export default function MyTipsGivenPage() {
  if (!tipsLinksEnabled()) notFound();
  return <MyTipsGiven />;
}
