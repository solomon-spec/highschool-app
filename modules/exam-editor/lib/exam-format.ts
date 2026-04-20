export type BlockType = "text" | "image" | "formula" | "table" | "list" | "html";

export type TextBlock = {
  id: string;
  type: "text";
  text: string;
};

export type ImageBlock = {
  id: string;
  type: "image";
  url: string;
  alt: string;
  caption: string;
};

export type FormulaBlock = {
  id: string;
  type: "formula";
  latex: string;
  displayMode: boolean;
  caption: string;
};

export type TableBlock = {
  id: string;
  type: "table";
  rows: string[][];
  html: string;
  caption: string;
};

export type ListBlock = {
  id: string;
  type: "list";
  ordered: boolean;
  items: string[];
};

export type HtmlBlock = {
  id: string;
  type: "html";
  html: string;
  label: string;
};

export type ContentBlock =
  | TextBlock
  | ImageBlock
  | FormulaBlock
  | TableBlock
  | ListBlock
  | HtmlBlock;

export type RichContent = {
  blocks: ContentBlock[];
};

export type ExamResource = {
  id: string;
  title: string;
  role: "intro" | "shared" | "reference";
  content: RichContent;
};

export type ExamChoice = {
  id: string;
  key: string;
  content: RichContent;
};

export type ExamQuestion = {
  id: string;
  number: number;
  stem: RichContent;
  choices: ExamChoice[];
  answerKey: string;
  explanation: RichContent;
};

export type ExamDocument = {
  schemaVersion: 3;
  id: string;
  title: string;
  stream: string;
  subject: string;
  ethiopianYear: string;
  questionType: "single_choice";
  source: {
    provider: string;
    sourceUrl: string;
    externalId: string;
    importedFileName: string;
  };
  metadata: {
    notes: string[];
    tags: string[];
    status: "draft" | "published" | "archived";
  };
  resources: ExamResource[];
  questions: ExamQuestion[];
  revision: number;
  createdAt: string;
  updatedAt: string;
  searchText: string;
  stats: {
    questionCount: number;
    resourceCount: number;
    imageCount: number;
    tableCount: number;
    formulaCount: number;
  };
};

export type ExamSummary = {
  id: string;
  title: string;
  stream: string;
  subject: string;
  ethiopianYear: string;
  updatedAt: string;
  revision: number;
  status: ExamDocument["metadata"]["status"];
  questionCount: number;
  resourceCount: number;
  imageCount: number;
  formulaCount: number;
};

function nowIso(): string {
  return new Date().toISOString();
}

function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }

  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function slugify(value: string): string {
  return cleanText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "untitled";
}

export function cleanText(value: unknown): string {
  if (typeof value !== "string") {
    if (value === undefined || value === null) {
      return "";
    }
    return String(value).trim();
  }

  return value.trim();
}

export function createEmptyBlock(type: BlockType = "text"): ContentBlock {
  const id = createId("block");

  switch (type) {
    case "image":
      return { id, type, url: "", alt: "", caption: "" };
    case "formula":
      return { id, type, latex: "", displayMode: true, caption: "" };
    case "table":
      return { id, type, rows: [["", ""]], html: "", caption: "" };
    case "list":
      return { id, type, ordered: false, items: [""] };
    case "html":
      return { id, type, html: "", label: "HTML block" };
    case "text":
    default:
      return { id, type: "text", text: "" };
  }
}

export function createTextContent(value = ""): RichContent {
  return {
    blocks: [
      {
        id: createId("block"),
        type: "text",
        text: value
      }
    ]
  };
}

export function cloneRichContent(content: RichContent): RichContent {
  return {
    blocks: content.blocks.map((block) => {
      const nextId = createId("block");

      switch (block.type) {
        case "image":
          return { ...block, id: nextId };
        case "formula":
          return { ...block, id: nextId };
        case "table":
          return {
            ...block,
            id: nextId,
            rows: block.rows.map((row) => [...row])
          };
        case "list":
          return {
            ...block,
            id: nextId,
            items: [...block.items]
          };
        case "html":
          return { ...block, id: nextId };
        case "text":
        default:
          return { ...block, id: nextId };
      }
    })
  };
}

export function createExamChoiceDraft(index: number): ExamChoice {
  return {
    id: createId("choice"),
    key: String.fromCharCode(65 + index),
    content: createTextContent("")
  };
}

export function createExamQuestionDraft(index = 0): ExamQuestion {
  return {
    id: createId("question"),
    number: index + 1,
    stem: createTextContent(""),
    choices: Array.from({ length: 4 }, (_, choiceIndex) => createExamChoiceDraft(choiceIndex)),
    answerKey: "",
    explanation: createTextContent("")
  };
}

export function createExamResourceDraft(): ExamResource {
  return {
    id: createId("resource"),
    title: "New resource",
    role: "shared",
    content: createTextContent("")
  };
}

export function duplicateExamQuestion(question: ExamQuestion): ExamQuestion {
  return {
    ...question,
    id: createId("question"),
    stem: cloneRichContent(question.stem),
    choices: question.choices.map((choice, index) => ({
      id: createId("choice"),
      key: String.fromCharCode(65 + index),
      content: cloneRichContent(choice.content)
    })),
    explanation: cloneRichContent(question.explanation)
  };
}

function normalizeTextArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => cleanText(item)).filter(Boolean);
  }

  if (typeof value === "string") {
    return value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  return [];
}

function normalizeTableRows(value: unknown): string[][] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((row) => (Array.isArray(row) ? row.map((cell) => cleanText(cell)) : []))
    .filter((row) => row.length > 0);
}

export function normalizeRichContent(value: unknown): RichContent {
  if (typeof value === "string") {
    return createTextContent(value);
  }

  if (!value || typeof value !== "object") {
    return { blocks: [createEmptyBlock("text")] };
  }

  const record = value as Record<string, unknown>;
  const rawBlocks = Array.isArray(record.blocks) ? record.blocks : [];

  if (rawBlocks.length > 0) {
    return {
      blocks: rawBlocks.map((rawBlock) => {
        if (!rawBlock || typeof rawBlock !== "object") {
          return createEmptyBlock("text");
        }

        const block = rawBlock as Record<string, unknown>;
        const type = cleanText(block.type) as BlockType;
        const baseId = cleanText(block.id) || createId("block");
        const displayModeValue = block.displayMode ?? block.display ?? block.mode;

        switch (type) {
          case "image":
            return {
              id: baseId,
              type,
              url: cleanText(block.url || block.src),
              alt: cleanText(block.alt),
              caption: cleanText(block.caption)
            } satisfies ImageBlock;
          case "formula":
            return {
              id: baseId,
              type,
              latex: cleanText(block.latex ?? block.formula ?? block.text),
              displayMode:
                typeof displayModeValue === "string"
                  ? cleanText(displayModeValue).toLowerCase() !== "inline"
                  : displayModeValue === undefined
                    ? true
                    : Boolean(displayModeValue),
              caption: cleanText(block.caption)
            } satisfies FormulaBlock;
          case "table":
            return {
              id: baseId,
              type,
              rows: normalizeTableRows(block.rows),
              html: cleanText(block.html),
              caption: cleanText(block.caption)
            } satisfies TableBlock;
          case "list":
            return {
              id: baseId,
              type,
              ordered: Boolean(block.ordered),
              items: normalizeTextArray(block.items)
            } satisfies ListBlock;
          case "html":
            return {
              id: baseId,
              type,
              html: cleanText(block.html),
              label: cleanText(block.label) || "HTML block"
            } satisfies HtmlBlock;
          case "text":
          default:
            return {
              id: baseId,
              type: "text",
              text: cleanText(block.text)
            } satisfies TextBlock;
        }
      })
    };
  }

  if (cleanText(record.html)) {
    return {
      blocks: [
        {
          id: createId("block"),
          type: "html",
          html: cleanText(record.html),
          label: "Imported HTML"
        }
      ]
    };
  }

  return createTextContent(cleanText(record.text));
}

function plainTextFromBlock(block: ContentBlock): string {
  switch (block.type) {
    case "text":
      return cleanText(block.text);
    case "image":
      return cleanText([block.alt, block.caption].join(" "));
    case "formula":
      return cleanText([block.latex, block.caption].join(" "));
    case "table":
      return cleanText([
        block.caption,
        block.html,
        block.rows.map((row) => row.join(" ")).join(" ")
      ].join(" "));
    case "list":
      return cleanText(block.items.join(" "));
    case "html":
      return cleanText([block.label, block.html].join(" "));
    default:
      return "";
  }
}

export function plainTextFromContent(content: RichContent): string {
  return cleanText(content.blocks.map((block) => plainTextFromBlock(block)).join(" "));
}

function inferSubjectFromLegacyExam(candidate: Record<string, unknown>): string {
  const explicit = cleanText(candidate.subject);
  if (explicit) {
    return explicit;
  }

  const legacySlug = cleanText(candidate.slug);
  if (legacySlug) {
    return legacySlug.split("-")[0] || "general";
  }

  const title = cleanText(candidate.title);
  if (title) {
    return slugify(title.split(/\s+/).slice(0, 2).join(" "));
  }

  return "general";
}

function createResource(partial?: Partial<ExamResource>): ExamResource {
  return {
    id: partial?.id || createId("resource"),
    title: partial?.title || "Reference resource",
    role: partial?.role || "shared",
    content: normalizeRichContent(partial?.content)
  };
}

function normalizeChoice(choice: unknown, index: number): ExamChoice {
  const record = choice && typeof choice === "object" ? (choice as Record<string, unknown>) : {};
  const key = String.fromCharCode(65 + index);

  return {
    id: cleanText(record.id) || createId("choice"),
    key,
    content: normalizeRichContent(record.content ?? record.text)
  };
}

function ensureChoiceCount(choices: ExamChoice[]): ExamChoice[] {
  if (choices.length > 0) {
    return choices.map((choice, index) => ({
      ...choice,
      key: String.fromCharCode(65 + index)
    }));
  }

  return Array.from({ length: 4 }, (_, index) => normalizeChoice({}, index));
}

function normalizeQuestion(question: unknown, index: number): ExamQuestion {
  const record = question && typeof question === "object" ? (question as Record<string, unknown>) : {};
  const rawChoices = Array.isArray(record.choices) ? record.choices : Array.isArray(record.options) ? record.options : [];
  const choices = ensureChoiceCount(rawChoices.map((choice, choiceIndex) => normalizeChoice(choice, choiceIndex)));
  const answerKey = cleanText(
    record.answerKey ??
      record.answer ??
      record.answer_key ??
      record.correct_choice ??
      record.correct_answer
  ).toUpperCase();

  return {
    id: cleanText(record.id) || createId("question"),
    number: Number(record.number) || index + 1,
    stem: normalizeRichContent(record.stem ?? record.question ?? record.text),
    choices,
    answerKey: choices.some((choice) => choice.key === answerKey) ? answerKey : "",
    explanation: normalizeRichContent(record.explanation ?? record.solution)
  };
}

function normalizeLegacyResource(item: Record<string, unknown>, index: number): ExamResource {
  return createResource({
    id: cleanText(item.id) || createId("resource"),
    title: cleanText(item.title) || `Imported resource ${index + 1}`,
    role: cleanText(item.role) === "intro" ? "intro" : "shared",
    content: normalizeRichContent(item.content ?? item.stem ?? item.text)
  });
}

function normalizeLegacyQuestion(item: Record<string, unknown>, index: number): ExamQuestion {
  const choices = Array.isArray(item.choices) ? item.choices : [];

  return {
    id: cleanText(item.id) || createId("question"),
    number: Number(item.number) || index + 1,
    stem: normalizeRichContent(item.stem ?? item.question ?? item.text),
    choices: ensureChoiceCount(choices.map((choice, choiceIndex) => normalizeChoice(choice, choiceIndex))),
    answerKey: "",
    explanation: normalizeRichContent(item.explanation)
  };
}

export function computeExamStats(document: ExamDocument): ExamDocument["stats"] {
  let imageCount = 0;
  let tableCount = 0;
  let formulaCount = 0;

  const allBlocks = [
    ...document.resources.flatMap((resource) => resource.content.blocks),
    ...document.questions.flatMap((question) => [
      ...question.stem.blocks,
      ...question.explanation.blocks,
      ...question.choices.flatMap((choice) => choice.content.blocks)
    ])
  ];

  for (const block of allBlocks) {
    if (block.type === "image") {
      imageCount += 1;
    }
    if (block.type === "table") {
      tableCount += 1;
    }
    if (block.type === "formula") {
      formulaCount += 1;
    }
  }

  return {
    questionCount: document.questions.length,
    resourceCount: document.resources.length,
    imageCount,
    tableCount,
    formulaCount
  };
}

function computeSearchText(document: ExamDocument): string {
  return cleanText([
    document.title,
    document.stream,
    document.subject,
    document.ethiopianYear,
    ...document.metadata.notes,
    ...document.resources.map((resource) => plainTextFromContent(resource.content)),
    ...document.questions.map((question) =>
      [
        plainTextFromContent(question.stem),
        plainTextFromContent(question.explanation),
        ...question.choices.map((choice) => plainTextFromContent(choice.content))
      ].join(" ")
    )
  ].join(" "));
}

export function normalizeExamDocument(input: unknown): ExamDocument {
  const timestamp = nowIso();
  const raw =
    input && typeof input === "object" && "exam" in (input as Record<string, unknown>)
      ? (input as Record<string, unknown>).exam
      : input;
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  const schemaVersion =
    typeof record.schemaVersion === "number"
      ? Number(record.schemaVersion)
      : typeof record.schema_version === "number"
        ? Number(record.schema_version)
        : 0;

  let resources: ExamResource[] = [];
  let questions: ExamQuestion[] = [];

  if (schemaVersion >= 3 && Array.isArray(record.questions)) {
    resources = Array.isArray(record.resources)
      ? record.resources.map((resource) => createResource(resource as Partial<ExamResource>))
      : [];
    questions = record.questions.map((question, index) => normalizeQuestion(question, index));
  } else if (Array.isArray(record.items)) {
    let resourceIndex = 0;
    let questionIndex = 0;

    for (const item of record.items) {
      if (!item || typeof item !== "object") {
        continue;
      }

      const legacy = item as Record<string, unknown>;
      if (cleanText(legacy.type) === "resource") {
        resources.push(normalizeLegacyResource(legacy, resourceIndex));
        resourceIndex += 1;
      } else {
        questions.push(normalizeLegacyQuestion(legacy, questionIndex));
        questionIndex += 1;
      }
    }
  } else if (Array.isArray(record.questions)) {
    questions = record.questions.map((question, index) => normalizeQuestion(question, index));
    resources = Array.isArray(record.resources)
      ? record.resources.map((resource) => createResource(resource as Partial<ExamResource>))
      : [];
  }

  const stream = cleanText(record.stream) || "general";
  const subject = cleanText(record.subject) || inferSubjectFromLegacyExam(record);
  const ethiopianYear = cleanText(record.ethiopianYear ?? record.ethiopian_year ?? record.year) || "unknown";
  const title =
    cleanText(record.title) ||
    `${ethiopianYear} ${subject.replace(/-/g, " ")} ${stream.replace(/-/g, " ")} exam`;
  const id =
    slugify(cleanText(record.id)) ||
    slugify(`${stream}-${ethiopianYear}-${subject}-${title}`);
  const sourceRecord = record.source && typeof record.source === "object" ? (record.source as Record<string, unknown>) : {};

  const normalized: ExamDocument = {
    schemaVersion: 3,
    id,
    title,
    stream,
    subject,
    ethiopianYear,
    questionType: "single_choice",
    source: {
      provider: cleanText(sourceRecord.provider) || "manual",
      sourceUrl: cleanText(sourceRecord.sourceUrl ?? record.url),
      externalId: cleanText(sourceRecord.externalId ?? record.id),
      importedFileName: cleanText(sourceRecord.importedFileName)
    },
    metadata: {
      notes: normalizeTextArray((record.metadata as Record<string, unknown> | undefined)?.notes ?? record.notes),
      tags: normalizeTextArray((record.metadata as Record<string, unknown> | undefined)?.tags),
      status:
        cleanText((record.metadata as Record<string, unknown> | undefined)?.status) === "published"
          ? "published"
          : cleanText((record.metadata as Record<string, unknown> | undefined)?.status) === "archived"
            ? "archived"
            : "draft"
    },
    resources,
    questions,
    revision: Number(record.revision) > 0 ? Number(record.revision) : 1,
    createdAt: cleanText(record.createdAt ?? record.created_at) || timestamp,
    updatedAt: cleanText(record.updatedAt ?? record.updated_at) || timestamp,
    searchText: "",
    stats: {
      questionCount: 0,
      resourceCount: 0,
      imageCount: 0,
      tableCount: 0,
      formulaCount: 0
    }
  };

  normalized.questions = normalized.questions.map((question, index) => ({
    ...question,
    number: index + 1,
    choices: ensureChoiceCount(question.choices)
  }));
  normalized.stats = computeExamStats(normalized);
  normalized.searchText = computeSearchText(normalized);
  return normalized;
}

export function normalizeImportPayload(payload: unknown): ExamDocument[] {
  if (!payload || (typeof payload !== "object" && !Array.isArray(payload))) {
    raiseImportError();
  }

  if (Array.isArray(payload)) {
    return payload.map((item) => normalizeExamDocument(item));
  }

  if (payload && typeof payload === "object" && Array.isArray((payload as Record<string, unknown>).exams)) {
    return ((payload as Record<string, unknown>).exams as unknown[]).map((item) => normalizeExamDocument(item));
  }

  if (payload && typeof payload === "object") {
    return [normalizeExamDocument(payload)];
  }

  raiseImportError();
}

function raiseImportError(): never {
  throw new Error("Unsupported exam import format.");
}

export function createBlankExam(): ExamDocument {
  return normalizeExamDocument({
    id: `draft-${createId("exam")}`,
    title: "New Entrance Exam",
    stream: "natural-science",
    subject: "biology",
    ethiopianYear: String(new Date().getFullYear()),
    source: {
      provider: "manual",
      sourceUrl: "",
      externalId: "",
      importedFileName: ""
    },
    metadata: {
      notes: [],
      tags: [],
      status: "draft"
    },
    resources: [],
    questions: [normalizeQuestion({}, 0)]
  });
}

export function summarizeExam(document: ExamDocument): ExamSummary {
  return {
    id: document.id,
    title: document.title,
    stream: document.stream,
    subject: document.subject,
    ethiopianYear: document.ethiopianYear,
    updatedAt: document.updatedAt,
    revision: document.revision,
    status: document.metadata.status,
    questionCount: document.stats.questionCount,
    resourceCount: document.stats.resourceCount,
    imageCount: document.stats.imageCount,
    formulaCount: document.stats.formulaCount
  };
}

export function withUpdatedTimestamp(document: ExamDocument): ExamDocument {
  const normalized = normalizeExamDocument({
    ...document,
    updatedAt: nowIso()
  });
  return normalized;
}
