import { Suspense } from "react";
import { JobDetail } from "../../../../components/connect/recruitment/JobsPublic";

export default async function Page({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  return <Suspense><JobDetail jobId={jobId} /></Suspense>;
}
