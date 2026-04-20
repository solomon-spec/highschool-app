import "server-only";

import { cp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { EXAM_ASSETS_DIR, STORAGE_ROOT_DIR } from "@/lib/storage/paths";

import { type EditorConfig } from "./editor-config";
import { slugify, type ExamDocument } from "./exam-format";

export type PublishedSyncStatus = "disabled" | "synced" | "removed" | "skipped" | "error";

export type PublishedSyncResult = {
  status: PublishedSyncStatus;
  directory: string | null;
  message?: string;
};

function isPathInside(target: string, container: string): boolean {
  const relative = path.relative(container, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function resolvePublishedSyncDirectory(config: EditorConfig): string | null {
  const configured = config.publishedSyncDirectory.trim();
  if (!configured) {
    return null;
  }

  const resolved = path.resolve(configured);
  const root = path.parse(resolved).root;

  if (resolved === root) {
    throw new Error("Published sync directory must point to a specific folder, not the filesystem root.");
  }

  if (isPathInside(resolved, STORAGE_ROOT_DIR)) {
    throw new Error("Published sync directory must live outside the local storage folder.");
  }

  return resolved;
}

function examPackageDirectory(syncRoot: string, examId: string): string {
  return path.join(syncRoot, slugify(examId));
}

function examAssetSourceDirectory(examId: string): string {
  return path.join(EXAM_ASSETS_DIR, "editor", slugify(examId));
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

export async function syncPublishedExamPackage(exam: ExamDocument, config: EditorConfig): Promise<PublishedSyncResult> {
  let syncRoot: string | null = null;

  try {
    syncRoot = resolvePublishedSyncDirectory(config);
    if (!syncRoot) {
      return {
        status: "disabled",
        directory: null
      };
    }

    const packageDirectory = examPackageDirectory(syncRoot, exam.id);

    if (exam.metadata.status !== "published") {
      const existed = await pathExists(packageDirectory);
      if (existed) {
        await rm(packageDirectory, { recursive: true, force: true });
      }

      return {
        status: existed ? "removed" : "skipped",
        directory: packageDirectory
      };
    }

    await mkdir(packageDirectory, { recursive: true });
    await writeFile(path.join(packageDirectory, "exam.json"), JSON.stringify(exam, null, 2), "utf8");

    const sourceAssets = examAssetSourceDirectory(exam.id);
    const targetAssets = path.join(packageDirectory, "assets");
    if (await pathExists(sourceAssets)) {
      await rm(targetAssets, { recursive: true, force: true });
      await cp(sourceAssets, targetAssets, { recursive: true });
    } else {
      await rm(targetAssets, { recursive: true, force: true });
    }

    return {
      status: "synced",
      directory: packageDirectory
    };
  } catch (error) {
    return {
      status: "error",
      directory: syncRoot ? examPackageDirectory(syncRoot, exam.id) : null,
      message: error instanceof Error ? error.message : "Could not sync the published exam package."
    };
  }
}

export async function removePublishedExamPackage(examId: string, config: EditorConfig): Promise<PublishedSyncResult> {
  let syncRoot: string | null = null;

  try {
    syncRoot = resolvePublishedSyncDirectory(config);
    if (!syncRoot) {
      return {
        status: "disabled",
        directory: null
      };
    }

    const packageDirectory = examPackageDirectory(syncRoot, examId);
    const existed = await pathExists(packageDirectory);
    if (existed) {
      await rm(packageDirectory, { recursive: true, force: true });
    }

    return {
      status: existed ? "removed" : "skipped",
      directory: packageDirectory
    };
  } catch (error) {
    return {
      status: "error",
      directory: syncRoot ? examPackageDirectory(syncRoot, examId) : null,
      message: error instanceof Error ? error.message : "Could not remove the published exam package."
    };
  }
}
