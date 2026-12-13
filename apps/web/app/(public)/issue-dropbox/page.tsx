import type { Metadata } from "next";
import { ReportProblem } from "../../../components/problem-reports/ReportProblem";

export const metadata: Metadata = {
  title: "FastQue Issue DropBox",
  robots: { index: false, follow: false },
};

export default function ReportProblemPage() {
  return <ReportProblem />;
}
