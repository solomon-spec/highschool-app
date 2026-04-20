import type { ToolDefinition } from "@/lib/tools/types";

export { ExamStudio } from "./components/exam-studio";
export { ExamReader } from "./components/exam-reader";

export const examEditorTool: ToolDefinition = {
  slug: "exam-editor",
  shortLabel: "EX",
  title: "Exam Editor",
  summary: "Import, edit, and export single-file entrance exam documents.",
  description:
    "Work inside a manuscript-style workspace for exam JSON, questions, resources, rich content blocks, and AI handoff batches.",
  href: "/tools/exam-editor",
  status: "ready"
};
