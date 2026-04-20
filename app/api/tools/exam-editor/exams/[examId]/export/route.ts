import { NextRequest, NextResponse } from "next/server";

import { readExam } from "@/modules/exam-editor/lib/exam-storage";
import { buildExamPackageFileName, createExamPackagePayload } from "@/modules/exam-editor/lib/exam-package";
import {
  buildBatchFileName,
  createCompactExamPayload,
  createCompactQuestionBatchPayload,
  filterQuestions,
  parseQuestionFilterList
} from "@/modules/exam-editor/lib/question-batches";

export const runtime = "nodejs";

export async function GET(request: NextRequest, context: { params: Promise<{ examId: string }> }) {
  const { examId } = await context.params;
  const exam = await readExam(examId);

  if (!exam) {
    return NextResponse.json({ message: "Exam not found." }, { status: 404 });
  }

  const filters = parseQuestionFilterList(request.nextUrl.searchParams.get("filters"));
  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page") || "1"));
  const pageSize = Math.max(1, Number(request.nextUrl.searchParams.get("pageSize") || "10"));
  const scope = request.nextUrl.searchParams.get("scope") || "batch";

  if (scope === "package") {
    const payload = await createExamPackagePayload(exam);
    const fileName = buildExamPackageFileName(exam);

    return new NextResponse(JSON.stringify(payload), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="${fileName}"`
      }
    });
  }

  const filteredQuestions = filterQuestions(exam.questions, filters);
  const total = filteredQuestions.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;
  const batchQuestions = filteredQuestions.slice(offset, offset + pageSize);
  const payload =
    scope === "full"
      ? createCompactExamPayload(exam)
      : createCompactQuestionBatchPayload(exam, batchQuestions, {
          page: safePage,
          pageSize,
          total,
          totalPages,
          filters
        });
  const fileName =
    scope === "full"
      ? `${exam.ethiopianYear}-${exam.stream}-${exam.subject}.compact.json`
      : buildBatchFileName(exam, { page: safePage, filters });

  return new NextResponse(JSON.stringify(payload), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="${fileName}"`
    }
  });
}
