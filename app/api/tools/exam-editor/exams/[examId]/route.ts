import { NextRequest, NextResponse } from "next/server";

import { normalizeExamDocument } from "@/modules/exam-editor/lib/exam-format";
import { deleteExam, readExam, saveExam } from "@/modules/exam-editor/lib/exam-storage";

export const runtime = "nodejs";

export async function GET(_: NextRequest, context: { params: Promise<{ examId: string }> }) {
  const { examId } = await context.params;
  const exam = await readExam(examId);

  if (!exam) {
    return NextResponse.json({ message: "Exam not found." }, { status: 404 });
  }

  return NextResponse.json({ exam });
}

export async function PUT(request: NextRequest, context: { params: Promise<{ examId: string }> }) {
  const { examId } = await context.params;
  const payload = (await request.json()) as { exam?: unknown; expectedRevision?: number };
  const exam = normalizeExamDocument(payload.exam);

  if (exam.id !== examId) {
    exam.id = examId;
  }

  try {
    const saved = await saveExam(exam, { expectedRevision: payload.expectedRevision });
    return NextResponse.json(saved);
  } catch (error) {
    if (error instanceof Error && error.name === "RevisionConflict") {
      return NextResponse.json({ message: "Revision conflict." }, { status: 409 });
    }

    throw error;
  }
}

export async function DELETE(_: NextRequest, context: { params: Promise<{ examId: string }> }) {
  const { examId } = await context.params;
  const deleted = await deleteExam(examId);

  if (!deleted.deleted) {
    return NextResponse.json({ message: "Exam not found." }, { status: 404 });
  }

  return NextResponse.json(deleted);
}
