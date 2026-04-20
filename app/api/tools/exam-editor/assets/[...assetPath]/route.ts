import { NextResponse } from "next/server";

import { readStoredAsset } from "@/modules/exam-editor/lib/exam-assets";

export const runtime = "nodejs";

export async function GET(_: Request, context: { params: Promise<{ assetPath: string[] }> }) {
  const { assetPath } = await context.params;
  const asset = await readStoredAsset(assetPath);

  if (!asset) {
    return NextResponse.json({ message: "Asset not found." }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(asset.content), {
    status: 200,
    headers: {
      "Content-Type": asset.contentType,
      "Cache-Control": "public, max-age=31536000, immutable"
    }
  });
}
