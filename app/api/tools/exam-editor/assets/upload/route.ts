import { NextResponse } from "next/server";

import { persistUploadedImage } from "@/modules/exam-editor/lib/exam-assets";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const formData = await request.formData();
  const file = formData.get("file");
  const examId = String(formData.get("examId") || "").trim();

  if (!(file instanceof File) || !file.type.startsWith("image/")) {
    return NextResponse.json({ message: "Expected an image file." }, { status: 400 });
  }

  if (!examId) {
    return NextResponse.json({ message: "Missing exam id." }, { status: 400 });
  }

  const url = await persistUploadedImage(file, examId);
  return NextResponse.json({ url });
}
