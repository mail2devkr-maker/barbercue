import { JobDetail } from "../../../../../components/talent/TalentPublicPages";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <JobDetail id={(await params).id} />;
}
