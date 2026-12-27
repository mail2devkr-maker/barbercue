import { notFound, redirect } from "next/navigation";
import { TipFlow } from "../../../../../components/tips/TipFlow";
import { tipsLinksEnabled } from "../../../../../lib/dashboard-flags";

/** "Tip Your Stylist" for one of the customer's own visits. */
export default async function NewTipPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!tipsLinksEnabled()) notFound();
  const q = await searchParams;
  const key = (["bookingId", "queueEntryId", "invoiceId"] as const).find((k) => typeof q[k] === "string");
  if (!key) redirect("/account/tips");
  return <TipFlow entry={{ kind: "mine", source: { [key]: q[key] as string }, channel: q.at === "bill" ? "CHECKOUT" : "DASHBOARD" }} />;
}
