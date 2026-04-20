import { notFound } from "next/navigation";

import { ExamReader } from "@/modules/exam-editor";
import { readExam } from "@/modules/exam-editor/lib/exam-storage";

export default async function ExamViewPage({ params }: { params: Promise<{ examId: string }> }) {
  const { examId } = await params;
  const exam = await readExam(examId);

  if (!exam) {
    notFound();
  }

  return <ExamReader exam={exam} />;
}
