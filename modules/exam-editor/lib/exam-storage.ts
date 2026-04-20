import "server-only";

import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { EXAM_EDITOR_EXAMS_DIR } from "@/lib/storage/paths";

import { deleteStoredAssets, externalizeExamAssets } from "./exam-assets";
import { readEditorConfig } from "./editor-config-storage";
import {
  createBlankExam,
  normalizeExamDocument,
  normalizeImportPayload,
  slugify,
  summarizeExam,
  type ExamDocument,
  type ExamSummary
} from "./exam-format";
import { expandExamPackagePayload, isExamPackagePayload } from "./exam-package";
import {
  expandCompactExamPayload,
  expandCompactQuestionBatchPayload,
  isCompactExamPayload,
  isCompactQuestionBatchPayload,
  mergeQuestionSubset
} from "./question-batches";
import {
  removePublishedExamPackage,
  syncPublishedExamPackage,
  type PublishedSyncResult
} from "./published-sync";

const EXAMS_DIR = EXAM_EDITOR_EXAMS_DIR;

type ListParams = {
  page: number;
  pageSize: number;
  query: string;
  stream: string;
  subject: string;
  year: string;
};

type SaveParams = {
  expectedRevision?: number;
};

type ExamGroup = {
  year: string;
  subjects: Array<{
    subject: string;
    items: ExamSummary[];
  }>;
};

export type SaveExamResult = {
  exam: ExamDocument;
  sync: PublishedSyncResult;
};

export type DeleteExamResult = {
  deleted: boolean;
  sync: PublishedSyncResult;
};

export type SyncPublishedExamsResult = {
  directory: string | null;
  total: number;
  synced: number;
  removed: number;
  skipped: number;
  errors: number;
};

async function ensureExamsDir(): Promise<void> {
  await mkdir(EXAMS_DIR, { recursive: true });
}

function examFilePath(examId: string): string {
  return path.join(EXAMS_DIR, `${slugify(examId)}.json`);
}

async function fileExists(target: string): Promise<boolean> {
  try {
    await readFile(target, "utf8");
    return true;
  } catch {
    return false;
  }
}

async function uniqueExamId(baseId: string): Promise<string> {
  let nextId = slugify(baseId);
  let counter = 1;

  while (await fileExists(examFilePath(nextId))) {
    counter += 1;
    nextId = `${slugify(baseId)}-${counter}`;
  }

  return nextId;
}

async function readExamFile(fileName: string): Promise<ExamDocument | null> {
  if (!fileName.endsWith(".json")) {
    return null;
  }

  const fullPath = path.join(EXAMS_DIR, fileName);
  const raw = await readFile(fullPath, "utf8");
  return normalizeExamDocument(JSON.parse(raw));
}

async function persistExamDocument(document: ExamDocument): Promise<SaveExamResult> {
  await writeFile(examFilePath(document.id), JSON.stringify(document, null, 2), "utf8");
  const config = await readEditorConfig();
  const sync = await syncPublishedExamPackage(document, config);

  return {
    exam: document,
    sync
  };
}

function buildExamGroups(documents: ExamDocument[]): ExamGroup[] {
  const yearMap = new Map<string, Map<string, ExamSummary[]>>();

  for (const document of documents) {
    const summary = summarizeExam(document);
    const subjectKey = document.subject || "general";
    const subjectMap = yearMap.get(document.ethiopianYear) ?? new Map<string, ExamSummary[]>();
    const subjectItems = subjectMap.get(subjectKey) ?? [];
    subjectItems.push(summary);
    subjectMap.set(subjectKey, subjectItems);
    yearMap.set(document.ethiopianYear, subjectMap);
  }

  return Array.from(yearMap.entries())
    .sort((left, right) => right[0].localeCompare(left[0]))
    .map(([year, subjects]) => ({
      year,
      subjects: Array.from(subjects.entries())
        .sort((left, right) => left[0].localeCompare(right[0]))
        .map(([subject, items]) => ({
          subject,
          items: [...items].sort((left, right) => {
            const subjectSort = left.subject.localeCompare(right.subject);
            if (subjectSort !== 0) {
              return subjectSort;
            }
            const streamSort = left.stream.localeCompare(right.stream);
            if (streamSort !== 0) {
              return streamSort;
            }
            return left.title.localeCompare(right.title);
          })
        }))
    }));
}

export async function listExams(params: ListParams): Promise<{
  items: ExamSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  facets: {
    streams: string[];
    subjects: string[];
    years: string[];
  };
  groups: ExamGroup[];
}> {
  await ensureExamsDir();
  const fileNames = await readdir(EXAMS_DIR);
  const documents = (await Promise.all(fileNames.map((fileName) => readExamFile(fileName)))).filter(
    (document): document is ExamDocument => Boolean(document)
  );

  const query = params.query.trim().toLowerCase();
  const filtered = documents.filter((document) => {
    if (params.stream !== "all" && document.stream !== params.stream) {
      return false;
    }
    if (params.subject !== "all" && document.subject !== params.subject) {
      return false;
    }
    if (params.year !== "all" && document.ethiopianYear !== params.year) {
      return false;
    }
    if (query && !document.searchText.toLowerCase().includes(query)) {
      return false;
    }
    return true;
  });

  filtered.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / params.pageSize));
  const safePage = Math.min(Math.max(1, params.page), totalPages);
  const offset = (safePage - 1) * params.pageSize;
  const items = filtered.slice(offset, offset + params.pageSize).map((document) => summarizeExam(document));

  const allSorted = [...documents].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

  return {
    items,
    total,
    page: safePage,
    pageSize: params.pageSize,
    totalPages,
    facets: {
      streams: Array.from(new Set(allSorted.map((document) => document.stream))).sort(),
      subjects: Array.from(new Set(allSorted.map((document) => document.subject))).sort(),
      years: Array.from(new Set(allSorted.map((document) => document.ethiopianYear))).sort((a, b) => b.localeCompare(a))
    },
    groups: buildExamGroups(filtered)
  };
}

export async function readExam(examId: string): Promise<ExamDocument | null> {
  await ensureExamsDir();
  const target = examFilePath(examId);
  if (!(await fileExists(target))) {
    return null;
  }

  const raw = await readFile(target, "utf8");
  return normalizeExamDocument(JSON.parse(raw));
}

export async function createExam(): Promise<ExamDocument> {
  await ensureExamsDir();
  const document = createBlankExam();
  document.id = await uniqueExamId(document.id);
  await writeFile(examFilePath(document.id), JSON.stringify(document, null, 2), "utf8");
  return document;
}

export async function saveExam(document: ExamDocument, params: SaveParams = {}): Promise<SaveExamResult> {
  await ensureExamsDir();
  const normalized = normalizeExamDocument(document);
  const existing = await readExam(normalized.id);

  if (existing && params.expectedRevision && existing.revision !== params.expectedRevision) {
    const error = new Error("Revision conflict");
    error.name = "RevisionConflict";
    throw error;
  }

  const nextDocument = normalizeExamDocument({
    ...normalized,
    revision: existing ? existing.revision + 1 : normalized.revision,
    createdAt: existing?.createdAt ?? normalized.createdAt,
    updatedAt: new Date().toISOString()
  });

  const externalized = normalizeExamDocument(await externalizeExamAssets(nextDocument, "editor", nextDocument.id));
  return persistExamDocument(externalized);
}

export async function importExamPayload(payload: unknown, importedFileName: string): Promise<ExamDocument[]> {
  await ensureExamsDir();
  const resolvedPayload = isExamPackagePayload(payload) ? expandExamPackagePayload(payload) : payload;

  if (isCompactQuestionBatchPayload(resolvedPayload)) {
    throw new Error("Question batch JSON must be imported into an open exam with Import JSON.");
  }

  const documents = isCompactExamPayload(resolvedPayload)
    ? [expandCompactExamPayload(resolvedPayload)]
    : normalizeImportPayload(resolvedPayload);
  const saved: ExamDocument[] = [];

  for (const document of documents) {
    const nextId = await uniqueExamId(document.id);
    const normalized = normalizeExamDocument({
      ...document,
      id: nextId,
      source: {
        ...document.source,
        importedFileName
      }
    });
    const externalized = normalizeExamDocument(await externalizeExamAssets(normalized, "editor", normalized.id));
    const result = await persistExamDocument(externalized);
    saved.push(result.exam);
  }

  return saved;
}

export async function replaceExamPayload(
  examId: string,
  payload: unknown,
  importedFileName: string,
  params: SaveParams = {}
): Promise<{ exam: ExamDocument; mode: "full" | "batch"; updatedQuestions: number } | null> {
  await ensureExamsDir();
  const existing = await readExam(examId);
  if (!existing) {
    return null;
  }

  if (params.expectedRevision && existing.revision !== params.expectedRevision) {
    const error = new Error("Revision conflict");
    error.name = "RevisionConflict";
    throw error;
  }

  const resolvedPayload = isExamPackagePayload(payload) ? expandExamPackagePayload(payload) : payload;

  if (isCompactQuestionBatchPayload(resolvedPayload)) {
    const batch = expandCompactQuestionBatchPayload(resolvedPayload);

    if (batch.examId && batch.examId !== examId) {
      throw new Error("This question batch belongs to a different exam.");
    }

    const merged = normalizeExamDocument({
      ...mergeQuestionSubset(existing, batch.questions),
      revision: existing.revision + 1,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
      source: {
        ...existing.source,
        importedFileName
      }
    });

    const externalized = normalizeExamDocument(await externalizeExamAssets(merged, "editor", examId));
    const result = await persistExamDocument(externalized);
    return {
      exam: result.exam,
      mode: "batch",
      updatedQuestions: batch.questions.length
    };
  }

  const normalized = normalizeExamDocument(
    isCompactExamPayload(resolvedPayload) ? expandCompactExamPayload(resolvedPayload) : resolvedPayload
  );
  const replaced = normalizeExamDocument({
    ...normalized,
    id: examId,
    revision: existing.revision + 1,
    createdAt: existing.createdAt,
    updatedAt: new Date().toISOString(),
    source: {
      ...normalized.source,
      importedFileName
    }
  });

  const externalized = normalizeExamDocument(await externalizeExamAssets(replaced, "editor", examId));
  const result = await persistExamDocument(externalized);
  return {
    exam: result.exam,
    mode: "full",
    updatedQuestions: result.exam.questions.length
  };
}

export async function deleteExam(examId: string): Promise<DeleteExamResult> {
  await ensureExamsDir();

  try {
    await unlink(examFilePath(examId));
    await deleteStoredAssets(["editor", examId]);
    const config = await readEditorConfig();
    const sync = await removePublishedExamPackage(examId, config);
    return {
      deleted: true,
      sync
    };
  } catch {
    return {
      deleted: false,
      sync: {
        status: "skipped",
        directory: null
      }
    };
  }
}

export async function syncPublishedExamsNow(): Promise<SyncPublishedExamsResult> {
  await ensureExamsDir();
  const fileNames = await readdir(EXAMS_DIR);
  const documents = (await Promise.all(fileNames.map((fileName) => readExamFile(fileName)))).filter(
    (document): document is ExamDocument => Boolean(document)
  );
  const config = await readEditorConfig();
  const results = await Promise.all(documents.map((document) => syncPublishedExamPackage(document, config)));

  return {
    directory: config.publishedSyncDirectory.trim() || null,
    total: results.length,
    synced: results.filter((result) => result.status === "synced").length,
    removed: results.filter((result) => result.status === "removed").length,
    skipped: results.filter((result) => result.status === "skipped" || result.status === "disabled").length,
    errors: results.filter((result) => result.status === "error").length
  };
}
