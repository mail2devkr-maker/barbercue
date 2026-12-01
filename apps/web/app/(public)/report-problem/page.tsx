import type { Metadata } from "next";
import { ReportProblem } from "../../../components/problem-reports/ReportProblem";

export const metadata: Metadata = {
  title: "Report a problem | FastQue",
  robots: { index: false, follow: false },
};

export default function ReportProblemPage() {
  return <ReportProblem />;
}
