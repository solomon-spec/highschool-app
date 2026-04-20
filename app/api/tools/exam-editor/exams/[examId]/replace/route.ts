import { NextResponse } from "next/server";

import { replaceExamPayload } from "@/modules/exam-editor/lib/exam-storage";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ examId: string }> }) {
  const { examId } = await context.params;
  const formData = await request.formData();
  const file = formData.get("file");
  const expectedRevision = Number(formData.get("expectedRevision") || "0");

  if (!(file instanceof File)) {
    return NextResponse.json({ message: "Expected a JSON file." }, { status: 400 });
  }

  try {
    const payload = JSON.parse(await file.text());
    const result = await replaceExamPayload(examId, payload, file.name, {
      expectedRevision: Number.isFinite(expectedRevision) ? expectedRevision : undefined
    });

    if (!result) {
      return NextResponse.json({ message: "Exam not found." }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Error && error.name === "RevisionConflict") {
      return NextResponse.json({ message: "Revision conflict." }, { status: 409 });
    }

    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Invalid JSON import file." },
      { status: 400 }
    );
  }
}
