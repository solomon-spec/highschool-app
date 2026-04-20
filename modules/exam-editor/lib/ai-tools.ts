import { cleanText, type ContentBlock, type ExamDocument, type ExamQuestion, type ExamResource, type RichContent } from "./exam-format";
import { filterResourcesForQuestions, formatResourceQuestionRange } from "./exam-context";
import {
  QUESTION_FILTER_DEFINITIONS,
  createCompactQuestionBatchPayload,
  type CompactQuestionBatchPayload,
  type QuestionFilterKey
} from "./question-batches";

export type AnswerCheckScope = "batch" | "exam";

export type SimplifiedResourceContext = {
  id: string;
  title: string;
  role: ExamResource["role"];
  questionRange: string;
  content: string;
};

export type AnswerCheckPayload = {
  v: "answer-check/v1";
  exam: {
    id: string;
    title: string;
    year: string;
    stream: string;
    subject: string;
    revision: number;
  };
  scope: {
    kind: AnswerCheckScope;
    questionCount: number;
    page?: number;
    pageSize?: number;
    total?: number;
    totalPages?: number;
    filters?: QuestionFilterKey[];
  };
  resources: SimplifiedResourceContext[];
  questions: Array<{
    id: string;
    number: number;
    stem: string;
    choices: Array<{
      key: string;
      text: string;
    }>;
    currentAnswer: string;
  }>;
};

function flattenBlockForAi(block: ContentBlock): string {
  switch (block.type) {
    case "text":
      return cleanText(block.text);
    case "formula":
      return cleanText(`[[FORMULA]] ${block.latex}${block.caption ? ` | ${block.caption}` : ""}`);
    case "image":
      return cleanText(
        `[[IMAGE]] url: ${block.url}${block.alt ? ` | alt: ${block.alt}` : ""}${block.caption ? ` | caption: ${block.caption}` : ""}`
      );
    case "table":
      return cleanText(
        [
          "[[TABLE]]",
          block.caption,
          block.html,
          block.rows.map((row) => row.join(" | ")).join("\n")
        ].join("\n")
      );
    case "list":
      return cleanText(`[[LIST]] ${block.items.map((item, index) => `${block.ordered ? `${index + 1}.` : "-"} ${item}`).join(" ")}`);
    case "html":
      return cleanText(`[[HTML]] ${block.label}${block.html ? ` | ${block.html}` : ""}`);
    default:
      return "";
  }
}

export function flattenContentForAi(content: RichContent): string {
  return cleanText(content.blocks.map((block) => flattenBlockForAi(block)).filter(Boolean).join("\n"));
}

function simplifyResource(resource: ExamResource): SimplifiedResourceContext {
  return {
    id: resource.id,
    title: resource.title,
    role: resource.role,
    questionRange: formatResourceQuestionRange(resource),
    content: flattenContentForAi(resource.content)
  };
}

function formatFilters(filters: QuestionFilterKey[]): string {
  if (filters.length === 0) {
    return "none";
  }

  return filters
    .map((filter) => QUESTION_FILTER_DEFINITIONS.find((definition) => definition.key === filter)?.label || filter)
    .join(", ");
}

export function buildPolishBatchPayload(
  exam: ExamDocument,
  questions: ExamQuestion[],
  options: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    filters: QuestionFilterKey[];
  }
): CompactQuestionBatchPayload {
  return createCompactQuestionBatchPayload(exam, questions, options);
}

export function getPolishResources(exam: ExamDocument, questions: ExamQuestion[]): SimplifiedResourceContext[] {
  return filterResourcesForQuestions(exam.resources, questions).map((resource) => simplifyResource(resource));
}

export function buildPolishRequest(params: {
  prompt: string;
  exam: ExamDocument;
  questions: ExamQuestion[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  filters: QuestionFilterKey[];
}): string {
  const payload = buildPolishBatchPayload(params.exam, params.questions, {
    page: params.page,
    pageSize: params.pageSize,
    total: params.total,
    totalPages: params.totalPages,
    filters: params.filters
  });
  const relatedResources = getPolishResources(params.exam, params.questions);
  const questionNumbers = params.questions.map((question) => question.number);

  return [
    params.prompt.trim(),
    "",
    "Scope summary:",
    JSON.stringify(
      {
        examId: params.exam.id,
        title: params.exam.title,
        year: params.exam.ethiopianYear,
        stream: params.exam.stream,
        subject: params.exam.subject,
        revision: params.exam.revision,
        batch: {
          page: params.page,
          pageSize: params.pageSize,
          totalMatchingQuestions: params.total,
          totalPages: params.totalPages,
          filters: formatFilters(params.filters),
          questionNumbers
        }
      },
      null,
      2
    ),
    "",
    "Related shared resources context:",
    JSON.stringify(relatedResources, null, 2),
    "",
    "Transport rules:",
    "- Return valid JSON only.",
    "- Return one full `exam-batch/v1` payload for this batch.",
    "- Do not include markdown fences or commentary.",
    "",
    "Input batch JSON:",
    JSON.stringify(payload, null, 2)
  ].join("\n");
}

export function buildAnswerCheckPayload(params: {
  exam: ExamDocument;
  scope: AnswerCheckScope;
  questions: ExamQuestion[];
  page?: number;
  pageSize?: number;
  total?: number;
  totalPages?: number;
  filters?: QuestionFilterKey[];
}): AnswerCheckPayload {
  const relevantResources =
    params.scope === "exam"
      ? params.exam.resources.map((resource) => simplifyResource(resource))
      : filterResourcesForQuestions(params.exam.resources, params.questions).map((resource) => simplifyResource(resource));

  return {
    v: "answer-check/v1",
    exam: {
      id: params.exam.id,
      title: params.exam.title,
      year: params.exam.ethiopianYear,
      stream: params.exam.stream,
      subject: params.exam.subject,
      revision: params.exam.revision
    },
    scope: {
      kind: params.scope,
      questionCount: params.questions.length,
      ...(params.scope === "batch"
        ? {
            page: params.page,
            pageSize: params.pageSize,
            total: params.total,
            totalPages: params.totalPages,
            ...(params.filters && params.filters.length > 0 ? { filters: params.filters } : {})
          }
        : {})
    },
    resources: relevantResources,
    questions: params.questions.map((question) => ({
      id: question.id,
      number: question.number,
      stem: flattenContentForAi(question.stem),
      choices: question.choices.map((choice) => ({
        key: choice.key,
        text: flattenContentForAi(choice.content)
      })),
      currentAnswer: question.answerKey
    }))
  };
}

export function buildAnswerCheckRequest(prompt: string, payload: AnswerCheckPayload): string {
  return [prompt.trim(), "", "Input payload:", JSON.stringify(payload, null, 2)].join("\n");
}
