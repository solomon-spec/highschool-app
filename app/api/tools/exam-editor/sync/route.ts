import { NextResponse } from "next/server";

import { syncPublishedExamsNow } from "@/modules/exam-editor/lib/exam-storage";

export const runtime = "nodejs";

export async function POST() {
  try {
    const summary = await syncPublishedExamsNow();
    return NextResponse.json({ summary });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Could not sync the published exam packages." },
      { status: 400 }
    );
  }
}
