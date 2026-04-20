import { NextResponse } from "next/server";

import { readEditorConfig, saveEditorConfig } from "@/modules/exam-editor/lib/editor-config-storage";

export const runtime = "nodejs";

export async function GET() {
  const config = await readEditorConfig();
  return NextResponse.json({ config });
}

export async function PUT(request: Request) {
  try {
    const payload = (await request.json()) as { config?: unknown } | unknown;
    const config = await saveEditorConfig(
      payload && typeof payload === "object" && "config" in (payload as Record<string, unknown>)
        ? (payload as { config?: unknown }).config
        : payload
    );
    return NextResponse.json({ config });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Could not save the editor configuration." },
      { status: 400 }
    );
  }
}
