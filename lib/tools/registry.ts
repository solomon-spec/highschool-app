import { examEditorTool } from "@/modules/exam-editor";

export const toolRegistry = [examEditorTool];

export function getToolBySlug(slug: string) {
  return toolRegistry.find((tool) => tool.slug === slug) ?? null;
}
