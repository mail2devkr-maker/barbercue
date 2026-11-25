import { Suspense } from "react";
import { OwnerOnly } from "../../../../../../components/owner/OwnerOnly";
import { SalonHireStaff } from "../../../../../../components/talent/EmployerWorkspace";

export default async function Page({ params }: { params: Promise<{ salonId: string }> }) {
  const { salonId } = await params;
  return <OwnerOnly><Suspense><SalonHireStaff salonId={salonId} /></Suspense></OwnerOnly>;
}
