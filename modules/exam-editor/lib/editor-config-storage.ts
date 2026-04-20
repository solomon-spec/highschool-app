import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { EXAM_EDITOR_CONFIG_PATH } from "@/lib/storage/paths";

import { DEFAULT_EDITOR_CONFIG, normalizeEditorConfig, type EditorConfig } from "./editor-config";

const CONFIG_PATH = EXAM_EDITOR_CONFIG_PATH;

async function ensureConfigDir(): Promise<void> {
  await mkdir(path.dirname(CONFIG_PATH), { recursive: true });
}

export async function readEditorConfig(): Promise<EditorConfig> {
  try {
    const raw = await readFile(CONFIG_PATH, "utf8");
    return normalizeEditorConfig(JSON.parse(raw));
  } catch (error) {
    const errorWithCode = error as NodeJS.ErrnoException;
    if (errorWithCode?.code === "ENOENT") {
      return DEFAULT_EDITOR_CONFIG;
    }
    throw error;
  }
}

export async function saveEditorConfig(input: unknown): Promise<EditorConfig> {
  await ensureConfigDir();
  const config = normalizeEditorConfig(input);
  await writeFile(CONFIG_PATH, JSON.stringify(config, null, 2), "utf8");
  return config;
}
