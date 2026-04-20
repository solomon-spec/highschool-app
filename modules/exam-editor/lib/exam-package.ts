import "server-only";

import path from "node:path";

import { readStoredAssetFromUrl } from "./exam-assets";
import { normalizeExamDocument, slugify, type ContentBlock, type ExamDocument, type RichContent } from "./exam-format";

export type ExamPackageAsset = {
  url: string;
  contentType: string;
  fileName: string;
  dataBase64: string;
};

export type ExamPackagePayload = {
  v: "exam-package/v1";
  exportedAt: string;
  exam: ExamDocument;
  assets: ExamPackageAsset[];
};

function imageBlocksFromContent(content: RichContent): ContentBlock[] {
  return content.blocks.filter((block) => block.type === "image");
}

function localAssetUrlsFromExam(exam: ExamDocument): string[] {
  const urls = new Set<string>();
  const contentGroups = [
    ...exam.resources.map((resource) => resource.content),
    ...exam.questions.flatMap((question) => [question.stem, question.explanation, ...question.choices.map((choice) => choice.content)])
  ];

  for (const content of contentGroups) {
    for (const block of imageBlocksFromContent(content)) {
      const imageBlock = block as Extract<ContentBlock, { type: "image" }>;
      if (imageBlock.url.startsWith("/api/tools/exam-editor/assets/") || imageBlock.url.startsWith("/api/assets/")) {
        urls.add(imageBlock.url);
      }
    }
  }

  return [...urls];
}

function fileNameFromAssetUrl(url: string): string {
  const trimmed = url.split("?")[0] || url;
  return path.posix.basename(trimmed) || "asset.bin";
}

export function isExamPackagePayload(payload: unknown): payload is ExamPackagePayload {
  return Boolean(payload && typeof payload === "object" && (payload as Record<string, unknown>).v === "exam-package/v1");
}

export function buildExamPackageFileName(exam: ExamDocument): string {
  return `${slugify(`${exam.ethiopianYear}-${exam.stream}-${exam.subject}-${exam.id}`)}.exam-package.json`;
}

export async function createExamPackagePayload(exam: ExamDocument): Promise<ExamPackagePayload> {
  const assets: ExamPackageAsset[] = [];

  for (const url of localAssetUrlsFromExam(exam)) {
    const asset = await readStoredAssetFromUrl(url);
    if (!asset) {
      continue;
    }

    assets.push({
      url,
      contentType: asset.contentType,
      fileName: fileNameFromAssetUrl(url),
      dataBase64: asset.content.toString("base64")
    });
  }

  return {
    v: "exam-package/v1",
    exportedAt: new Date().toISOString(),
    exam,
    assets
  };
}

export function expandExamPackagePayload(payload: ExamPackagePayload): ExamDocument {
  if (!payload.exam || typeof payload.exam !== "object") {
    throw new Error("Invalid exam package.");
  }

  const rawAssets = Array.isArray(payload.assets) ? payload.assets : [];
  const assetDataUrls = new Map(
    rawAssets
      .filter((item) => item && typeof item === "object")
      .map((item) => {
        const asset = item as ExamPackageAsset;
        const contentType = typeof asset.contentType === "string" && asset.contentType ? asset.contentType : "application/octet-stream";
        return [asset.url, `data:${contentType};base64,${asset.dataBase64}`] as const;
      })
  );
  const exam = normalizeExamDocument(payload.exam);

  const nextExam = structuredClone(exam) as ExamDocument;
  const contentGroups = [
    ...nextExam.resources.map((resource) => resource.content),
    ...nextExam.questions.flatMap((question) => [question.stem, question.explanation, ...question.choices.map((choice) => choice.content)])
  ];

  for (const content of contentGroups) {
    content.blocks = content.blocks.map((block) => {
      if (block.type !== "image") {
        return block;
      }

      const dataUrl = assetDataUrls.get(block.url);
      if (!dataUrl) {
        return block;
      }

      return {
        ...block,
        url: dataUrl
      };
    });
  }

  return normalizeExamDocument(nextExam);
}
