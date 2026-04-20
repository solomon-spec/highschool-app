import {
  cleanText,
  createEmptyBlock,
  normalizeExamDocument,
  plainTextFromContent,
  type BlockType,
  type ContentBlock,
  type ExamChoice,
  type ExamDocument,
  type ExamQuestion,
  type ExamResource,
  type RichContent
} from "./exam-format";

export type QuestionFilterKey =
  | "hasImage"
  | "hasFormula"
  | "hasTable"
  | "hasList"
  | "hasHtml"
  | "answerUnset"
  | "explanationUnset"
  | "choicesLessThan4"
  | "choicesMoreThan4";

export type QuestionFilterDefinition = {
  key: QuestionFilterKey;
  label: string;
};

export type CompactBlock =
  | { t: "t"; v: string }
  | { t: "i"; u: string; a?: string; c?: string }
  | { t: "f"; x: string; d?: 1; c?: string }
  | { t: "tb"; r: string[][]; h?: string; c?: string }
  | { t: "l"; i: string[]; o?: 1 }
  | { t: "h"; v: string; l?: string };

export type CompactContent = string | CompactBlock[];

export type CompactQuestionChoice = {
  k: string;
  v: CompactContent;
};

export type CompactQuestion = {
  i: string;
  n: number;
  s: CompactContent;
  c: CompactQuestionChoice[];
  a?: string;
  e?: CompactContent;
};

export type CompactResource = {
  i?: string;
  t: string;
  r?: ExamResource["role"];
  c: CompactContent;
};

export type CompactExamMeta = {
  id: string;
  title: string;
  year: string;
  stream: string;
  subject: string;
  rev?: number;
};

export type CompactExamPayload = {
  v: "exam/v1";
  m: CompactExamMeta;
  r?: CompactResource[];
  q: CompactQuestion[];
};

export type CompactQuestionBatchPayload = {
  v: "exam-batch/v1";
  m: CompactExamMeta;
  g: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    filters?: QuestionFilterKey[];
  };
  q: CompactQuestion[];
};

export const QUESTION_FILTER_DEFINITIONS: QuestionFilterDefinition[] = [
  { key: "hasImage", label: "Has image" },
  { key: "hasFormula", label: "Has formula" },
  { key: "hasTable", label: "Has table" },
  { key: "hasList", label: "Has list" },
  { key: "hasHtml", label: "Has HTML" },
  { key: "answerUnset", label: "Answer unset" },
  { key: "explanationUnset", label: "Explanation unset" },
  { key: "choicesLessThan4", label: "Choices < 4" },
  { key: "choicesMoreThan4", label: "Choices > 4" }
];

function isMeaningfulText(value: string): boolean {
  return cleanText(value).length > 0;
}

function isBlockEmpty(block: ContentBlock): boolean {
  switch (block.type) {
    case "text":
      return !isMeaningfulText(block.text);
    case "image":
      return !isMeaningfulText(block.url) && !isMeaningfulText(block.alt) && !isMeaningfulText(block.caption);
    case "formula":
      return !isMeaningfulText(block.latex) && !isMeaningfulText(block.caption);
    case "table":
      return (
        block.rows.every((row) => row.every((cell) => !isMeaningfulText(cell))) &&
        !isMeaningfulText(block.html) &&
        !isMeaningfulText(block.caption)
      );
    case "list":
      return block.items.every((item) => !isMeaningfulText(item));
    case "html":
      return !isMeaningfulText(block.html) && !isMeaningfulText(block.label);
    default:
      return false;
  }
}

function isRichContentEmpty(content: RichContent): boolean {
  if (content.blocks.length === 0) {
    return true;
  }

  return content.blocks.every((block) => isBlockEmpty(block));
}

function questionBlocks(question: ExamQuestion): ContentBlock[] {
  return [
    ...question.stem.blocks,
    ...question.explanation.blocks,
    ...question.choices.flatMap((choice) => choice.content.blocks)
  ];
}

function questionHasBlockType(question: ExamQuestion, type: BlockType): boolean {
  return questionBlocks(question).some((block) => block.type === type && !isBlockEmpty(block));
}

export function questionMatchesFilter(question: ExamQuestion, filter: QuestionFilterKey): boolean {
  switch (filter) {
    case "hasImage":
      return questionHasBlockType(question, "image");
    case "hasFormula":
      return questionHasBlockType(question, "formula");
    case "hasTable":
      return questionHasBlockType(question, "table");
    case "hasList":
      return questionHasBlockType(question, "list");
    case "hasHtml":
      return questionHasBlockType(question, "html");
    case "answerUnset":
      return !isMeaningfulText(question.answerKey);
    case "explanationUnset":
      return isRichContentEmpty(question.explanation);
    case "choicesLessThan4":
      return question.choices.length < 4;
    case "choicesMoreThan4":
      return question.choices.length > 4;
    default:
      return false;
  }
}

export function questionMatchesFilters(question: ExamQuestion, filters: QuestionFilterKey[]): boolean {
  if (filters.length === 0) {
    return true;
  }

  return filters.every((filter) => questionMatchesFilter(question, filter));
}

export function filterQuestions(questions: ExamQuestion[], filters: QuestionFilterKey[]): ExamQuestion[] {
  return questions.filter((question) => questionMatchesFilters(question, filters));
}

export function summarizeQuestionFilterCounts(questions: ExamQuestion[]): Record<QuestionFilterKey, number> {
  const counts = Object.fromEntries(
    QUESTION_FILTER_DEFINITIONS.map((definition) => [definition.key, 0])
  ) as Record<QuestionFilterKey, number>;

  for (const question of questions) {
    for (const definition of QUESTION_FILTER_DEFINITIONS) {
      if (questionMatchesFilter(question, definition.key)) {
        counts[definition.key] += 1;
      }
    }
  }

  return counts;
}

function compactContent(content: RichContent): CompactContent {
  const meaningfulBlocks = content.blocks.filter((block) => !isBlockEmpty(block));

  if (meaningfulBlocks.length === 0) {
    return "";
  }

  if (meaningfulBlocks.length === 1 && meaningfulBlocks[0]?.type === "text") {
    return meaningfulBlocks[0].text;
  }

  return meaningfulBlocks.map((block) => {
    switch (block.type) {
      case "image":
        return {
          t: "i",
          u: block.url,
          ...(isMeaningfulText(block.alt) ? { a: block.alt } : {}),
          ...(isMeaningfulText(block.caption) ? { c: block.caption } : {})
        } satisfies CompactBlock;
      case "formula":
        return {
          t: "f",
          x: block.latex,
          ...(block.displayMode ? { d: 1 } : {}),
          ...(isMeaningfulText(block.caption) ? { c: block.caption } : {})
        } satisfies CompactBlock;
      case "table":
        return {
          t: "tb",
          r: block.rows,
          ...(isMeaningfulText(block.html) ? { h: block.html } : {}),
          ...(isMeaningfulText(block.caption) ? { c: block.caption } : {})
        } satisfies CompactBlock;
      case "list":
        return {
          t: "l",
          i: block.items.filter((item) => isMeaningfulText(item)),
          ...(block.ordered ? { o: 1 } : {})
        } satisfies CompactBlock;
      case "html":
        return {
          t: "h",
          v: block.html,
          ...(isMeaningfulText(block.label) ? { l: block.label } : {})
        } satisfies CompactBlock;
      case "text":
      default:
        return {
          t: "t",
          v: block.text
        } satisfies CompactBlock;
    }
  });
}

function expandCompactContent(value: unknown): RichContent {
  if (typeof value === "string") {
    return {
      blocks: [
        {
          id: crypto.randomUUID(),
          type: "text",
          text: value
        }
      ]
    };
  }

  if (!Array.isArray(value)) {
    return { blocks: [createEmptyBlock("text")] };
  }

  const blocks = value
    .map((rawBlock): ContentBlock | null => {
      if (!rawBlock || typeof rawBlock !== "object") {
        return null;
      }

      const block = rawBlock as Record<string, unknown>;
      const type = cleanText(block.t);

      switch (type) {
        case "i":
          return {
            id: crypto.randomUUID(),
            type: "image",
            url: cleanText(block.u),
            alt: cleanText(block.a),
            caption: cleanText(block.c)
          };
        case "f":
          return {
            id: crypto.randomUUID(),
            type: "formula",
            latex: cleanText(block.x),
            displayMode: Boolean(block.d),
            caption: cleanText(block.c)
          };
        case "tb":
          return {
            id: crypto.randomUUID(),
            type: "table",
            rows: Array.isArray(block.r)
              ? block.r.map((row) => (Array.isArray(row) ? row.map((cell) => cleanText(cell)) : []))
              : [],
            html: cleanText(block.h),
            caption: cleanText(block.c)
          };
        case "l":
          return {
            id: crypto.randomUUID(),
            type: "list",
            items: Array.isArray(block.i) ? block.i.map((item) => cleanText(item)).filter(Boolean) : [],
            ordered: Boolean(block.o)
          };
        case "h":
          return {
            id: crypto.randomUUID(),
            type: "html",
            html: cleanText(block.v),
            label: cleanText(block.l) || "HTML block"
          };
        case "t":
        default:
          return {
            id: crypto.randomUUID(),
            type: "text",
            text: cleanText(block.v)
          };
      }
    })
    .filter((block): block is ContentBlock => Boolean(block));

  return {
    blocks: blocks.length > 0 ? blocks : [createEmptyBlock("text")]
  };
}

function compactQuestion(question: ExamQuestion): CompactQuestion {
  return {
    i: question.id,
    n: question.number,
    s: compactContent(question.stem),
    c: question.choices.map((choice) => ({
      k: choice.key,
      v: compactContent(choice.content)
    })),
    ...(isMeaningfulText(question.answerKey) ? { a: question.answerKey } : {}),
    ...(isRichContentEmpty(question.explanation) ? {} : { e: compactContent(question.explanation) })
  };
}

function expandCompactQuestion(question: CompactQuestion, index: number): ExamQuestion {
  const questionRecord = question as CompactQuestion & Record<string, unknown>;
  const rawChoices = Array.isArray(questionRecord.c)
    ? questionRecord.c
    : Array.isArray(questionRecord.choices)
      ? questionRecord.choices
      : [];
  const choices: ExamChoice[] = rawChoices
    .map((choice, choiceIndex) => {
      if (!choice || typeof choice !== "object") {
        return null;
      }

      const choiceRecord = choice as Record<string, unknown>;
      return {
        id: cleanText(choiceRecord.id) || crypto.randomUUID(),
        key: cleanText(choiceRecord.k ?? choiceRecord.key).toUpperCase() || String.fromCharCode(65 + choiceIndex),
        content: expandCompactContent(choiceRecord.v ?? choiceRecord.content ?? choiceRecord.text)
      };
    })
    .filter((choice): choice is ExamChoice => Boolean(choice));

  return {
    id: cleanText(questionRecord.i ?? questionRecord.id) || crypto.randomUUID(),
    number: Number(questionRecord.n ?? questionRecord.number) || index + 1,
    stem: expandCompactContent(questionRecord.s ?? questionRecord.stem ?? questionRecord.question ?? questionRecord.text),
    choices,
    answerKey: cleanText(
      questionRecord.a ??
        questionRecord.answerKey ??
        questionRecord.answer ??
        questionRecord.answer_key ??
        questionRecord.correct_choice ??
        questionRecord.correct_answer
    ).toUpperCase(),
    explanation:
      questionRecord.e !== undefined || questionRecord.explanation !== undefined || questionRecord.solution !== undefined
        ? expandCompactContent(questionRecord.e ?? questionRecord.explanation ?? questionRecord.solution)
        : { blocks: [createEmptyBlock("text")] }
  };
}

function compactResource(resource: ExamResource): CompactResource {
  return {
    ...(isMeaningfulText(resource.id) ? { i: resource.id } : {}),
    t: resource.title,
    ...(resource.role !== "shared" ? { r: resource.role } : {}),
    c: compactContent(resource.content)
  };
}

function expandCompactResource(resource: CompactResource): ExamResource {
  return {
    id: cleanText(resource.i) || crypto.randomUUID(),
    title: cleanText(resource.t) || "Reference resource",
    role: resource.r === "intro" || resource.r === "reference" ? resource.r : "shared",
    content: expandCompactContent(resource.c)
  };
}

export function isCompactExamPayload(payload: unknown): payload is CompactExamPayload {
  return Boolean(payload && typeof payload === "object" && (payload as Record<string, unknown>).v === "exam/v1");
}

export function isCompactQuestionBatchPayload(payload: unknown): payload is CompactQuestionBatchPayload {
  return Boolean(payload && typeof payload === "object" && (payload as Record<string, unknown>).v === "exam-batch/v1");
}

export function createCompactExamPayload(document: ExamDocument): CompactExamPayload {
  return {
    v: "exam/v1",
    m: {
      id: document.id,
      title: document.title,
      year: document.ethiopianYear,
      stream: document.stream,
      subject: document.subject,
      rev: document.revision
    },
    ...(document.resources.length > 0 ? { r: document.resources.map((resource) => compactResource(resource)) } : {}),
    q: document.questions.map((question) => compactQuestion(question))
  };
}

export function createCompactQuestionBatchPayload(
  document: ExamDocument,
  questions: ExamQuestion[],
  options: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    filters: QuestionFilterKey[];
  }
): CompactQuestionBatchPayload {
  return {
    v: "exam-batch/v1",
    m: {
      id: document.id,
      title: document.title,
      year: document.ethiopianYear,
      stream: document.stream,
      subject: document.subject,
      rev: document.revision
    },
    g: {
      page: options.page,
      pageSize: options.pageSize,
      total: options.total,
      totalPages: options.totalPages,
      ...(options.filters.length > 0 ? { filters: options.filters } : {})
    },
    q: questions.map((question) => compactQuestion(question))
  };
}

export function expandCompactExamPayload(payload: CompactExamPayload): ExamDocument {
  return normalizeExamDocument({
    id: payload.m.id,
    title: payload.m.title,
    ethiopianYear: payload.m.year,
    stream: payload.m.stream,
    subject: payload.m.subject,
    revision: payload.m.rev,
    resources: Array.isArray(payload.r) ? payload.r.map((resource) => expandCompactResource(resource)) : [],
    questions: Array.isArray(payload.q) ? payload.q.map((question, index) => expandCompactQuestion(question, index)) : []
  });
}

export function expandCompactQuestionBatchPayload(payload: CompactQuestionBatchPayload): {
  examId: string;
  revision?: number;
  questions: ExamQuestion[];
} {
  return {
    examId: cleanText(payload.m.id),
    revision: typeof payload.m.rev === "number" ? payload.m.rev : undefined,
    questions: Array.isArray(payload.q) ? payload.q.map((question, index) => expandCompactQuestion(question, index)) : []
  };
}

export function mergeQuestionSubset(document: ExamDocument, questions: ExamQuestion[]): ExamDocument {
  const nextQuestions = [...document.questions];

  for (const incoming of questions) {
    const byIdIndex = nextQuestions.findIndex((question) => question.id === incoming.id);
    if (byIdIndex >= 0) {
      nextQuestions[byIdIndex] = {
        ...incoming,
        number: nextQuestions[byIdIndex].number
      };
      continue;
    }

    const byNumberIndex = nextQuestions.findIndex((question) => question.number === incoming.number);
    if (byNumberIndex >= 0) {
      nextQuestions[byNumberIndex] = {
        ...incoming,
        number: nextQuestions[byNumberIndex].number,
        id: nextQuestions[byNumberIndex].id
      };
      continue;
    }

    nextQuestions.push(incoming);
  }

  return normalizeExamDocument({
    ...document,
    questions: nextQuestions
  });
}

export function parseQuestionFilterList(value: string | null | undefined): QuestionFilterKey[] {
  if (!value) {
    return [];
  }

  const allowed = new Set(QUESTION_FILTER_DEFINITIONS.map((definition) => definition.key));
  return value
    .split(",")
    .map((item) => cleanText(item))
    .filter((item): item is QuestionFilterKey => allowed.has(item as QuestionFilterKey));
}

export function buildBatchFileName(document: ExamDocument, options: { page: number; filters: QuestionFilterKey[] }): string {
  const parts = [document.ethiopianYear, document.stream, document.subject, `batch-${options.page}`];
  if (options.filters.length > 0) {
    parts.push(options.filters.join("-"));
  }

  return `${parts.filter(Boolean).join("-")}.json`;
}

export function createQuestionFilterPreview(question: ExamQuestion): string {
  return cleanText([
    plainTextFromContent(question.stem),
    ...question.choices.map((choice) => plainTextFromContent(choice.content)),
    plainTextFromContent(question.explanation)
  ].join(" "));
}
