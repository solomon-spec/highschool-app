import { NextRequest, NextResponse } from "next/server";

import { createExam, listExams } from "@/modules/exam-editor/lib/exam-storage";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const page = Number(searchParams.get("page") || "1");
  const pageSize = Number(searchParams.get("pageSize") || "12");
  const query = searchParams.get("query") || "";
  const stream = searchParams.get("stream") || "all";
  const subject = searchParams.get("subject") || "all";
  const year = searchParams.get("year") || "all";

  const payload = await listExams({
    page: Number.isFinite(page) ? page : 1,
    pageSize: Number.isFinite(pageSize) ? pageSize : 12,
    query,
    stream,
    subject,
    year
  });

  return NextResponse.json(payload);
}

export async function POST() {
  const exam = await createExam();
  return NextResponse.json({ exam }, { status: 201 });
}
