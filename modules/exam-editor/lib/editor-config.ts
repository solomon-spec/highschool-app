import { cleanText } from "./exam-format";

export type EditorConfig = {
  schemaVersion: 1;
  polishPrompt: string;
  answerCheckPrompt: string;
  publishedSyncDirectory: string;
};

export const DEFAULT_POLISH_PROMPT = [
  "You are an exam-JSON polishing assistant.",
  "",
  "I will give you related shared resources plus one `exam-batch/v1` JSON payload.",
  "",
  "Hard rules:",
  "- Return valid JSON only.",
  "- Return the full updated `exam-batch/v1` payload.",
  "- Preserve question IDs, numbering, order, and choices.",
  "- Do not change the meaning of the content.",
  "- Do not drop questions from the batch.",
  "- Do not invent new questions or resources.",
  "",
  "Allowed work:",
  "- Add missing answer keys only when you are highly confident.",
  "- Add short explanations when they are missing or empty.",
  "- Convert misclassified formulas, lists, tables, and similar blocks into the correct structure.",
  "- Keep image URLs unchanged.",
  "",
  "If you are unsure about a field, preserve it as-is."
].join("\n");

export const DEFAULT_ANSWER_CHECK_PROMPT = [
  "You are checking whether the current answers in an entrance-exam payload are correct.",
  "",
  "I will give you simplified JSON with shared resources, questions, choices, and `currentAnswer`.",
  "",
  "Return valid JSON only in this shape:",
  "{",
  '  "summary": {',
  '    "checked": 0,',
  '    "correct": 0,',
  '    "needsReview": 0',
  "  },",
  '  "results": [',
  "    {",
  '      "id": "question-id",',
  '      "number": 1,',
  '      "currentAnswer": "A",',
  '      "isCorrect": true,',
  '      "suggestedAnswer": "A",',
  '      "reason": "Short justification."',
  "    }",
  "  ]",
  "}",
  "",
  "Use the shared resources when the question depends on them.",
  "If you are not confident, mark the question for review in the reason."
].join("\n");

export const DEFAULT_EDITOR_CONFIG: EditorConfig = {
  schemaVersion: 1,
  polishPrompt: DEFAULT_POLISH_PROMPT,
  answerCheckPrompt: DEFAULT_ANSWER_CHECK_PROMPT,
  publishedSyncDirectory: ""
};

export function normalizeEditorConfig(input: unknown): EditorConfig {
  const record = input && typeof input === "object" ? (input as Record<string, unknown>) : {};

  return {
    schemaVersion: 1,
    polishPrompt: cleanText(record.polishPrompt) || DEFAULT_EDITOR_CONFIG.polishPrompt,
    answerCheckPrompt: cleanText(record.answerCheckPrompt) || DEFAULT_EDITOR_CONFIG.answerCheckPrompt,
    publishedSyncDirectory: cleanText(record.publishedSyncDirectory)
  };
}
