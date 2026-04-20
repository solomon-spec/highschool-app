import { NextResponse } from "next/server";

import { summarizeExam } from "@/modules/exam-editor/lib/exam-format";
import { importExamPayload } from "@/modules/exam-editor/lib/exam-storage";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const formData = await request.formData();
  const file = formData.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json({ message: "Expected a JSON file." }, { status: 400 });
  }

  const raw = await file.text();

  try {
    const payload = JSON.parse(raw);
    const exams = await importExamPayload(payload, file.name);
    return NextResponse.json({
      exams: exams.map((exam) => summarizeExam(exam))
    });
  } catch (error) {
    return NextResponse.json(
      {
        message: error instanceof Error ? error.message : "Invalid JSON import file."
      },
      { status: 400 }
    );
  }
}
