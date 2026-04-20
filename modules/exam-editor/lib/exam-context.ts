import { plainTextFromContent, type ExamQuestion, type ExamResource } from "./exam-format";

export type ResourceQuestionRange = {
  start: number;
  end: number | null;
};

export function inferResourceQuestionRange(resource: ExamResource): ResourceQuestionRange | null {
  if (resource.role === "intro") {
    return { start: 1, end: null };
  }

  const text = plainTextFromContent(resource.content);
  const patterns: RegExp[] = [
    /\b(?:questions?|items?)\s+(\d+)\s*[-–]\s*(\d+)/i,
    /\b(?:questions?|items?)\s+(\d+)\s*(?:and|&)\s*(\d+)/i,
    /\b(?:questions?|items?)\s+(\d+)\s+to\s+(\d+)/i,
    /\b(?:for\s+)?(?:question|item)\s+(\d+)/i
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) {
      continue;
    }

    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : null;
    if (Number.isFinite(start) && (!match[2] || Number.isFinite(end))) {
      return {
        start,
        end
      };
    }
  }

  return null;
}

export function formatResourceQuestionRange(resource: ExamResource): string {
  if (resource.role === "intro") {
    return "intro";
  }

  const range = inferResourceQuestionRange(resource);
  if (!range) {
    return "unspecified";
  }

  if (range.end && range.end !== range.start) {
    return `questions ${range.start}-${range.end}`;
  }

  return `question ${range.start}`;
}

export function filterResourcesForQuestions(resources: ExamResource[], questions: ExamQuestion[]): ExamResource[] {
  const selectedNumbers = new Set(questions.map((question) => question.number));

  return resources.filter((resource) => {
    if (resource.role === "intro") {
      return true;
    }

    const range = inferResourceQuestionRange(resource);
    if (!range) {
      return true;
    }

    if (!range.end || range.end === range.start) {
      return selectedNumbers.has(range.start);
    }

    for (let current = range.start; current <= range.end; current += 1) {
      if (selectedNumbers.has(current)) {
        return true;
      }
    }

    return false;
  });
}
