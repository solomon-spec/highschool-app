import "server-only";

import { createHash } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { EXAM_ASSETS_DIR } from "@/lib/storage/paths";

import { type ContentBlock, type ExamDocument } from "./exam-format";

export const ASSET_URL_PREFIX = "/api/tools/exam-editor/assets";
const LEGACY_ASSET_URL_PREFIXES = ["/api/assets"];

type StoreAssetOptions = {
  contentType?: string;
  fileNameHint?: string;
  namespaceSegments: string[];
};

function sanitizeSegment(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "") || "asset";
}

function sanitizeFileBase(value: string): string {
  const name = path.parse(value).name || value;
  return sanitizeSegment(name) || "image";
}

function extensionFromContentType(contentType: string): string {
  switch (contentType.split(";", 1)[0].trim().toLowerCase()) {
    case "image/png":
      return ".png";
    case "image/jpeg":
      return ".jpg";
    case "image/webp":
      return ".webp";
    case "image/gif":
      return ".gif";
    case "image/svg+xml":
      return ".svg";
    case "image/avif":
      return ".avif";
    case "image/bmp":
      return ".bmp";
    default:
      return "";
  }
}

function inferContentTypeFromPath(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".svg":
      return "image/svg+xml";
    case ".avif":
      return "image/avif";
    case ".bmp":
      return "image/bmp";
    default:
      return "application/octet-stream";
  }
}

function ensureLeadingSlash(value: string): string {
  return value.startsWith("/") ? value : `/${value}`;
}

function assetUrlFromSegments(segments: string[]): string {
  return `${ASSET_URL_PREFIX}/${segments.map((segment) => encodeURIComponent(segment)).join("/")}`;
}

function assetRouteSegmentsFromUrl(value: string): string[] | null {
  const prefixes = [ASSET_URL_PREFIX, ...LEGACY_ASSET_URL_PREFIXES];

  for (const prefix of prefixes) {
    if (!value.startsWith(`${prefix}/`)) {
      continue;
    }

    return value
      .slice(prefix.length + 1)
      .split("/")
      .filter(Boolean)
      .map((segment) => decodeURIComponent(segment));
  }

  return null;
}

export async function readStoredAssetFromUrl(value: string): Promise<{
  content: Buffer;
  contentType: string;
} | null> {
  const routeSegments = assetRouteSegmentsFromUrl(value);
  if (!routeSegments) {
    return null;
  }

  return readStoredAsset(routeSegments);
}

function parseDataUrl(value: string): { contentType: string; buffer: Buffer } | null {
  const match = value.match(/^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,(.+)$/i);
  if (!match) {
    return null;
  }

  const contentType = match[1]?.trim() || "application/octet-stream";
  return {
    contentType,
    buffer: Buffer.from(match[2], "base64")
  };
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function isAssetUrl(value: string): boolean {
  return assetRouteSegmentsFromUrl(value) !== null;
}

function isLocalFileReference(value: string): boolean {
  if (!value || isHttpUrl(value) || value.startsWith("data:") || isAssetUrl(value)) {
    return false;
  }

  return path.isAbsolute(value);
}

export function assetFilePathFromRouteSegments(routeSegments: string[]): string | null {
  const sanitized = routeSegments.map((segment) => sanitizeSegment(decodeURIComponent(segment)));
  const target = path.resolve(EXAM_ASSETS_DIR, ...sanitized);

  if (!target.startsWith(EXAM_ASSETS_DIR)) {
    return null;
  }

  return target;
}

export async function readStoredAsset(routeSegments: string[]): Promise<{
  content: Buffer;
  contentType: string;
} | null> {
  const filePath = assetFilePathFromRouteSegments(routeSegments);
  if (!filePath) {
    return null;
  }

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      return null;
    }

    return {
      content: await readFile(filePath),
      contentType: inferContentTypeFromPath(filePath)
    };
  } catch {
    return null;
  }
}

export async function storeAssetBuffer(buffer: Buffer, options: StoreAssetOptions): Promise<string> {
  const namespaceSegments = options.namespaceSegments.map((segment) => sanitizeSegment(segment));
  const fileBase = sanitizeFileBase(options.fileNameHint || "image");
  const contentType = options.contentType || "application/octet-stream";
  const extension = extensionFromContentType(contentType) || path.extname(options.fileNameHint || "") || ".bin";
  const fingerprint = createHash("sha256").update(buffer).digest("hex").slice(0, 24);
  const fileName = `${fileBase}-${fingerprint}${extension}`;
  const dirPath = path.join(EXAM_ASSETS_DIR, ...namespaceSegments);
  const filePath = path.join(dirPath, fileName);

  await mkdir(dirPath, { recursive: true });

  try {
    await stat(filePath);
  } catch {
    await writeFile(filePath, buffer);
  }

  return assetUrlFromSegments([...namespaceSegments, fileName]);
}

export async function persistUploadedImage(file: File, examId: string): Promise<string> {
  const buffer = Buffer.from(await file.arrayBuffer());
  return storeAssetBuffer(buffer, {
    contentType: file.type || inferContentTypeFromPath(file.name),
    fileNameHint: file.name,
    namespaceSegments: ["editor", examId]
  });
}

export async function deleteStoredAssets(namespaceSegments: string[]): Promise<void> {
  const sanitized = namespaceSegments.map((segment) => sanitizeSegment(segment));
  const target = path.resolve(EXAM_ASSETS_DIR, ...sanitized);

  if (!target.startsWith(EXAM_ASSETS_DIR)) {
    return;
  }

  await rm(target, { recursive: true, force: true });
}

export async function externalizeExamAssets(document: ExamDocument, namespace: string, examId: string): Promise<ExamDocument> {
  const nextDocument = structuredClone(document) as ExamDocument;

  async function externalizeBlock(block: ContentBlock): Promise<ContentBlock> {
    if (block.type !== "image") {
      return block;
    }

    const rawUrl = block.url.trim();
    if (!rawUrl || isHttpUrl(rawUrl)) {
      return block;
    }

    const assetRouteSegments = assetRouteSegmentsFromUrl(rawUrl);
    if (assetRouteSegments) {
      return {
        ...block,
        url: assetUrlFromSegments(assetRouteSegments)
      };
    }

    const dataUrl = parseDataUrl(rawUrl);
    if (dataUrl) {
      const storedUrl = await storeAssetBuffer(dataUrl.buffer, {
        contentType: dataUrl.contentType,
        fileNameHint: `${block.id}`,
        namespaceSegments: [namespace, examId]
      });

      return { ...block, url: storedUrl };
    }

    if (isLocalFileReference(rawUrl)) {
      const content = await readFile(rawUrl);
      const storedUrl = await storeAssetBuffer(content, {
        contentType: inferContentTypeFromPath(rawUrl),
        fileNameHint: path.basename(rawUrl),
        namespaceSegments: [namespace, examId]
      });

      return { ...block, url: storedUrl };
    }

    return {
      ...block,
      url: ensureLeadingSlash(rawUrl)
    };
  }

  async function externalizeBlocks(blocks: ContentBlock[]): Promise<ContentBlock[]> {
    return Promise.all(blocks.map((block) => externalizeBlock(block)));
  }

  for (const resource of nextDocument.resources) {
    resource.content.blocks = await externalizeBlocks(resource.content.blocks);
  }

  for (const question of nextDocument.questions) {
    question.stem.blocks = await externalizeBlocks(question.stem.blocks);
    question.explanation.blocks = await externalizeBlocks(question.explanation.blocks);

    for (const choice of question.choices) {
      choice.content.blocks = await externalizeBlocks(choice.content.blocks);
    }
  }

  return nextDocument;
}
