import { notFound } from "next/navigation";
import { AdminConcierge } from "../../../../../components/concierge/AdminConcierge";
import { conciergeEnabled } from "../../../../../lib/dashboard-flags";

export default function AdminConciergePage() {
  if (!conciergeEnabled()) notFound();
  return <AdminConcierge />;
}
