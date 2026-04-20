"use client";

import { useDeferredValue, useEffect, useRef, useState } from "react";

import { AiToolsDialog } from "./ai-tools-dialog";
import { QuestionCard } from "./question-card";
import { ResourceCard } from "./resource-card";
import { DEFAULT_EDITOR_CONFIG, type EditorConfig } from "../lib/editor-config";
import {
  createExamQuestionDraft,
  createExamResourceDraft,
  duplicateExamQuestion,
  normalizeExamDocument,
  type ExamDocument,
  type ExamSummary
} from "../lib/exam-format";
import { parsePastedJson } from "../lib/pasted-json";
import {
  QUESTION_FILTER_DEFINITIONS,
  filterQuestions,
  summarizeQuestionFilterCounts,
  type QuestionFilterKey
} from "../lib/question-batches";


type LibraryResponse = {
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
  groups: Array<{
    year: string;
    subjects: Array<{
      subject: string;
      items: ExamSummary[];
    }>;
  }>;
};

type StatusTone = "neutral" | "success" | "warning";

type ConfigResponse = {
  config: EditorConfig;
};

type PublishedSyncResponse = {
  status: "disabled" | "synced" | "removed" | "skipped" | "error";
  directory: string | null;
  message?: string;
};

type SaveExamResponse = {
  exam: ExamDocument;
  sync: PublishedSyncResponse;
};

type DeleteExamResponse = {
  deleted: boolean;
  sync: PublishedSyncResponse;
};

type SyncSummaryResponse = {
  summary: {
    directory: string | null;
    total: number;
    synced: number;
    removed: number;
    skipped: number;
    errors: number;
  };
};

type EditorTab = "library" | "editor" | "archive" | "configuration";

const QUESTION_PAGE_SIZE_OPTIONS = [10, 20, 25, 50];
const EDITOR_TABS: EditorTab[] = ["library", "editor", "archive", "configuration"];
const TAB_META: Record<EditorTab, { label: string; short: string; hint: string }> = {
  library: {
    label: "Explorer",
    short: "EX",
    hint: "Browse exam files and open a workspace item."
  },
  editor: {
    label: "Editor",
    short: "ED",
    hint: "Modify the active exam, questions, and resources."
  },
  archive: {
    label: "Archive",
    short: "AR",
    hint: "Review publishing and archive workflows."
  },
  configuration: {
    label: "Configuration",
    short: "CF",
    hint: "Tune shared prompts and editor settings."
  }
};

function formatDate(value: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric"
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function sumCounts(items: ExamSummary[], field: "questionCount" | "resourceCount" | "imageCount" | "formulaCount") {
  return items.reduce((total, item) => total + item[field], 0);
}

function formatLabel(value: string): string {
  return value
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function countGroupedItems(group: LibraryResponse["groups"][number]): number {
  return group.subjects.reduce((total, subjectGroup) => total + subjectGroup.items.length, 0);
}

async function readJson<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as T & { message?: string };
  if (!response.ok) {
    throw new Error(payload.message || "Request failed.");
  }
  return payload;
}

function formatSyncMessage(sync: PublishedSyncResponse): string {
  switch (sync.status) {
    case "synced":
      return sync.directory ? ` Synced published package to ${sync.directory}.` : " Synced published package.";
    case "removed":
      return sync.directory ? ` Removed the synced package from ${sync.directory}.` : " Removed the synced package.";
    case "error":
      return sync.message ? ` Local save succeeded, but sync failed: ${sync.message}` : " Local save succeeded, but sync failed.";
    case "disabled":
    case "skipped":
    default:
      return "";
  }
}

type ExamStudioProps = {
  showActivityBar?: boolean;
};

export function ExamStudio({ showActivityBar = true }: ExamStudioProps) {
  const [tab, setTab] = useState<EditorTab>("library");
  const [library, setLibrary] = useState<LibraryResponse>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 12,
    totalPages: 1,
    facets: {
      streams: [],
      subjects: [],
      years: []
    },
    groups: []
  });
  const [query, setQuery] = useState("");
  const [stream, setStream] = useState("all");
  const [subject, setSubject] = useState("all");
  const [year, setYear] = useState("all");
  const [page, setPage] = useState(1);
  const [activeExam, setActiveExam] = useState<ExamDocument | null>(null);
  const [expandedQuestionId, setExpandedQuestionId] = useState<string | null>(null);
  const [expandedResourceId, setExpandedResourceId] = useState<string | null>(null);
  const [questionFilters, setQuestionFilters] = useState<QuestionFilterKey[]>([]);
  const [questionPage, setQuestionPage] = useState(1);
  const [questionPageSize, setQuestionPageSize] = useState(10);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusTone, setStatusTone] = useState<StatusTone>("neutral");
  const [statusMessage, setStatusMessage] = useState(
    "Browse your archive, import an exam package or JSON file, or start a fresh manuscript."
  );
  const [editorConfig, setEditorConfig] = useState<EditorConfig>(DEFAULT_EDITOR_CONFIG);
  const [configDirty, setConfigDirty] = useState(false);
  const [configBusy, setConfigBusy] = useState(false);
  const [aiToolsOpen, setAiToolsOpen] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [expandedYears, setExpandedYears] = useState<string[]>([]);
  const deferredQuery = useDeferredValue(query);
  const activeTabMeta = TAB_META[tab];
  const activeFileLabel = activeExam ? `${activeExam.id}.json` : "no-file-open";
  const syncDirectoryConfigured = editorConfig.publishedSyncDirectory.trim().length > 0;

  async function loadLibrary(nextPage = page) {
    setBusy(true);
    const params = new URLSearchParams({
      page: String(nextPage),
      pageSize: "12",
      query: deferredQuery,
      stream,
      subject,
      year
    });

    try {
      const response = await fetch(`/api/tools/exam-editor/exams?${params.toString()}`);
      const payload = await readJson<LibraryResponse>(response);
      setLibrary(payload);
    } catch (error) {
      setStatusTone("warning");
      setStatusMessage(error instanceof Error ? error.message : "Could not load the exam library.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void loadLibrary(1);
    setPage(1);
  }, [deferredQuery, stream, subject, year]);

  useEffect(() => {
    setQuestionPage(1);
  }, [questionFilters, questionPageSize, activeExam?.id]);

  useEffect(() => {
    let cancelled = false;

    async function loadConfig() {
      setConfigBusy(true);

      try {
        const response = await fetch("/api/tools/exam-editor/config");
        const payload = await readJson<ConfigResponse>(response);
        if (cancelled) {
          return;
        }

        setEditorConfig(payload.config);
        setConfigDirty(false);
      } catch (error) {
        if (!cancelled) {
          setStatusTone("warning");
          setStatusMessage(error instanceof Error ? error.message : "Could not load the editor configuration.");
        }
      } finally {
        if (!cancelled) {
          setConfigBusy(false);
        }
      }
    }

    void loadConfig();

    return () => {
      cancelled = true;
    };
  }, []);

  async function openExam(examId: string) {
    setBusy(true);

    try {
      const response = await fetch(`/api/tools/exam-editor/exams/${examId}`);
      const payload = await readJson<{ exam: ExamDocument }>(response);
      setActiveExam(payload.exam);
      setExpandedQuestionId(payload.exam.questions[0]?.id ?? null);
      setExpandedResourceId(null);
      setAiToolsOpen(false);
      setDirty(false);
      setTab("editor");
      setStatusTone("neutral");
      setStatusMessage(`Opened ${payload.exam.title}. Revision ${payload.exam.revision}.`);
    } catch (error) {
      setStatusTone("warning");
      setStatusMessage(error instanceof Error ? error.message : "Could not open the selected exam.");
    } finally {
      setBusy(false);
    }
  }

  function patchExam(mutator: (draft: ExamDocument) => void) {
    setActiveExam((current) => {
      if (!current) {
        return current;
      }

      const draft = structuredClone(current) as ExamDocument;
      mutator(draft);
      return normalizeExamDocument(draft);
    });
    setDirty(true);
    setStatusTone("warning");
    setStatusMessage("You have unsaved changes in this manuscript.");
  }

  function patchConfig(mutator: (draft: EditorConfig) => void) {
    setEditorConfig((current) => {
      const draft = { ...current };
      mutator(draft);
      return draft;
    });
    setConfigDirty(true);
    setStatusTone("warning");
    setStatusMessage("Workspace configuration has unsaved changes.");
  }

  async function createExam() {
    setBusy(true);

    try {
      const response = await fetch("/api/tools/exam-editor/exams", { method: "POST" });
      const payload = await readJson<{ exam: ExamDocument }>(response);
      setActiveExam(payload.exam);
      setExpandedQuestionId(payload.exam.questions[0]?.id ?? null);
      setExpandedResourceId(null);
      setAiToolsOpen(false);
      setTab("editor");
      setDirty(false);
      setStatusTone("success");
      setStatusMessage("A new exam manuscript is ready.");
      await loadLibrary();
    } catch (error) {
      setStatusTone("warning");
      setStatusMessage(error instanceof Error ? error.message : "Could not create a new exam.");
    } finally {
      setBusy(false);
    }
  }

  async function saveExam(): Promise<ExamDocument | null> {
    if (!activeExam) {
      return null;
    }

    setBusy(true);

    try {
      const response = await fetch(`/api/tools/exam-editor/exams/${activeExam.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          exam: activeExam,
          expectedRevision: activeExam.revision
        })
      });

      if (response.status === 409) {
        setStatusTone("warning");
        setStatusMessage("A newer version of this exam exists. Reload it before saving again.");
        return null;
      }

      const payload = await readJson<SaveExamResponse>(response);
      setActiveExam(payload.exam);
      setDirty(false);
      setStatusTone(payload.sync.status === "error" ? "warning" : "success");
      setStatusMessage(`Saved ${payload.exam.title}. Revision ${payload.exam.revision}.${formatSyncMessage(payload.sync)}`);
      await loadLibrary();
      return payload.exam;
    } catch (error) {
      setStatusTone("warning");
      setStatusMessage(error instanceof Error ? error.message : "Could not save the current exam.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function savePromptConfig() {
    setConfigBusy(true);

    try {
      const response = await fetch("/api/tools/exam-editor/config", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          config: editorConfig
        })
      });
      const payload = await readJson<ConfigResponse>(response);
      setEditorConfig(payload.config);
      setConfigDirty(false);
      setStatusTone("success");
      setStatusMessage("Workspace configuration saved.");
    } catch (error) {
      setStatusTone("warning");
      setStatusMessage(error instanceof Error ? error.message : "Could not save the editor configuration.");
    } finally {
      setConfigBusy(false);
    }
  }

  async function syncPublishedPackages() {
    setConfigBusy(true);

    try {
      const response = await fetch("/api/tools/exam-editor/sync", {
        method: "POST"
      });
      const payload = await readJson<SyncSummaryResponse>(response);
      setStatusTone(payload.summary.errors > 0 ? "warning" : "success");
      setStatusMessage(
        payload.summary.errors > 0
          ? `Synced ${payload.summary.synced} published exam package(s), removed ${payload.summary.removed}, and hit ${payload.summary.errors} sync error(s).`
          : `Synced ${payload.summary.synced} published exam package(s) and removed ${payload.summary.removed} outdated package(s).`
      );
    } catch (error) {
      setStatusTone("warning");
      setStatusMessage(error instanceof Error ? error.message : "Could not sync the published exam packages.");
    } finally {
      setConfigBusy(false);
    }
  }

  async function importExamFile(file: File) {
    const formData = new FormData();
    formData.append("file", file);
    setBusy(true);

    try {
      const response = await fetch("/api/tools/exam-editor/import", {
        method: "POST",
        body: formData
      });
      const payload = await readJson<{ exams: ExamSummary[] }>(response);
      setStatusTone("success");
      setStatusMessage(`Imported ${payload.exams.length} exam file${payload.exams.length === 1 ? "" : "s"}.`);
      await loadLibrary();
      if (payload.exams[0]) {
        await openExam(payload.exams[0].id);
      }
    } catch (error) {
      setStatusTone("warning");
      setStatusMessage(error instanceof Error ? error.message : "Could not import the selected file.");
    } finally {
      setBusy(false);
    }
  }

  async function replaceExamFile(file: File) {
    if (!activeExam) {
      return;
    }

    setBusy(true);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("expectedRevision", String(activeExam.revision));

      const response = await fetch(`/api/tools/exam-editor/exams/${activeExam.id}/replace`, {
        method: "POST",
        body: formData
      });

      if (response.status === 409) {
        setStatusTone("warning");
        setStatusMessage("A newer version of this exam exists. Reload it before replacing the JSON.");
        return;
      }

      const payload = await readJson<{ exam: ExamDocument; mode: "full" | "batch"; updatedQuestions: number }>(response);
      setActiveExam(payload.exam);
      setExpandedQuestionId(payload.mode === "batch" ? null : payload.exam.questions[0]?.id ?? null);
      setExpandedResourceId(null);
      setDirty(false);
      setStatusTone("success");
      setStatusMessage(
        payload.mode === "batch"
          ? `Imported ${payload.updatedQuestions} question${payload.updatedQuestions === 1 ? "" : "s"} into ${payload.exam.title}.`
          : `Replaced ${payload.exam.title} with the imported exam file.`
      );
      await loadLibrary();
    } catch (error) {
      setStatusTone("warning");
      setStatusMessage(error instanceof Error ? error.message : "Could not replace the current exam.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteExamRecord(examId: string) {
    const confirmed = window.confirm("Delete this exam from the editor library?");
    if (!confirmed) {
      return;
    }

    setBusy(true);

    try {
      const response = await fetch(`/api/tools/exam-editor/exams/${examId}`, {
        method: "DELETE"
      });
      const payload = await readJson<DeleteExamResponse>(response);

      if (activeExam?.id === examId) {
        setActiveExam(null);
        setExpandedQuestionId(null);
        setExpandedResourceId(null);
        setAiToolsOpen(false);
        setDirty(false);
        setTab("library");
      }

      setStatusTone(payload.sync.status === "error" ? "warning" : "success");
      setStatusMessage(`Exam deleted from the editor library.${formatSyncMessage(payload.sync)}`);
      await loadLibrary();
    } catch (error) {
      setStatusTone("warning");
      setStatusMessage(error instanceof Error ? error.message : "Could not delete the selected exam.");
    } finally {
      setBusy(false);
    }
  }

  function triggerImport() {
    importInputRef.current?.click();
  }

  function triggerReplace() {
    if (!activeExam) {
      return;
    }

    if (dirty && !window.confirm("Import JSON into this exam and discard unsaved changes?")) {
      return;
    }

    replaceInputRef.current?.click();
  }

  function exportExamBatch() {
    if (!activeExam) {
      return;
    }

    if (filteredQuestions.length === 0) {
      setStatusTone("warning");
      setStatusMessage("There are no matching questions to export for the current filter.");
      return;
    }

    const params = new URLSearchParams({
      scope: "batch",
      page: String(safeQuestionPage),
      pageSize: String(questionPageSize)
    });

    if (questionFilters.length > 0) {
      params.set("filters", questionFilters.join(","));
    }

    window.location.href = `/api/tools/exam-editor/exams/${activeExam.id}/export?${params.toString()}`;
  }

  function exportExamPackage() {
    if (!activeExam) {
      return;
    }

    window.location.href = `/api/tools/exam-editor/exams/${activeExam.id}/export?scope=package`;
  }

  async function openAiTools() {
    if (!activeExam) {
      return;
    }

    if (dirty) {
      const saved = await saveExam();
      if (!saved) {
        return;
      }
    }

    setAiToolsOpen(true);
  }

  async function importPolishedJson(value: string): Promise<boolean> {
    if (!activeExam) {
      return false;
    }

    setBusy(true);

    try {
      const parsed = parsePastedJson(value);
      const formData = new FormData();
      formData.append(
        "file",
        new File([JSON.stringify(parsed, null, 2)], `${activeExam.id}-polished.json`, {
          type: "application/json"
        })
      );
      formData.append("expectedRevision", String(activeExam.revision));

      const response = await fetch(`/api/tools/exam-editor/exams/${activeExam.id}/replace`, {
        method: "POST",
        body: formData
      });

      if (response.status === 409) {
        setStatusTone("warning");
        setStatusMessage("A newer version of this exam exists. Reopen it before importing polished JSON.");
        return false;
      }

      const payload = await readJson<{ exam: ExamDocument; mode: "full" | "batch"; updatedQuestions: number }>(response);
      setActiveExam(payload.exam);
      setExpandedQuestionId(
        expandedQuestionId && payload.exam.questions.some((question) => question.id === expandedQuestionId)
          ? expandedQuestionId
          : payload.exam.questions[0]?.id ?? null
      );
      setDirty(false);
      setStatusTone("success");
      setStatusMessage(
        payload.mode === "batch"
          ? `Imported polished ${payload.updatedQuestions} question${payload.updatedQuestions === 1 ? "" : "s"} into ${payload.exam.title}.`
          : `Replaced ${payload.exam.title} with the polished exam file.`
      );
      await loadLibrary();
      return true;
    } catch (error) {
      setStatusTone("warning");
      setStatusMessage(error instanceof Error ? error.message : "Could not import the polished JSON.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function openExamView(examId: string) {
    window.open(`/tools/exam-editor/view/${examId}`, "_blank", "noopener,noreferrer");
  }

  function toggleYearGroup(yearValue: string) {
    setExpandedYears((current) =>
      current.includes(yearValue) ? current.filter((value) => value !== yearValue) : [...current, yearValue]
    );
  }

  function addResource() {
    const resource = createExamResourceDraft();
    patchExam((draft) => {
      draft.resources.push(resource);
    });
    setExpandedResourceId(resource.id);
  }

  function addQuestion() {
    const question = createExamQuestionDraft(activeExam?.questions.length ?? 0);
    patchExam((draft) => {
      draft.questions.push(question);
    });
    setExpandedQuestionId(question.id);
  }

  function toggleQuestionFilter(filter: QuestionFilterKey) {
    setQuestionFilters((current) =>
      current.includes(filter) ? current.filter((item) => item !== filter) : [...current, filter]
    );
  }

  const filterCounts = activeExam ? summarizeQuestionFilterCounts(activeExam.questions) : null;
  const filteredQuestions = activeExam ? filterQuestions(activeExam.questions, questionFilters) : [];
  const questionTotalPages = Math.max(1, Math.ceil(filteredQuestions.length / questionPageSize));
  const safeQuestionPage = Math.min(questionPage, questionTotalPages);
  const questionOffset = (safeQuestionPage - 1) * questionPageSize;
  const pagedQuestions = filteredQuestions.slice(questionOffset, questionOffset + questionPageSize);
  const activeQuestion = activeExam
    ? pagedQuestions.find((question) => question.id === expandedQuestionId) ?? null
    : null;
  const questionRows = activeQuestion ? pagedQuestions.filter((question) => question.id !== activeQuestion.id) : pagedQuestions;

  return (
    <div className={`manuscript-app ${showActivityBar ? "" : "manuscript-app--embedded"}`}>
      <input
        ref={importInputRef}
        hidden
        type="file"
        accept="application/json"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (!file) {
            return;
          }

          void importExamFile(file);
          event.target.value = "";
        }}
      />
      <input
        ref={replaceInputRef}
        hidden
        type="file"
        accept="application/json"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (!file) {
            return;
          }

          void replaceExamFile(file);
          event.target.value = "";
        }}
      />

      {showActivityBar ? (
        <aside className="activity-bar">
          <div className="activity-bar__brand">EX</div>

          <nav className="activity-bar__nav" aria-label="Workspace areas">
            {EDITOR_TABS.map((item) => (
              <button
                key={item}
                type="button"
                title={TAB_META[item].label}
                className={`activity-bar__button ${tab === item ? "activity-bar__button--active" : ""}`}
                onClick={() => setTab(item)}
              >
                {TAB_META[item].short}
              </button>
            ))}
          </nav>

          <div className="activity-bar__footer">{busy ? "..." : "ok"}</div>
        </aside>
      ) : null}

      <aside className="sidebar">
        <div className="brand-block">
          <p className="brand-mark">Exam Workspace</p>
          <p className="brand-subtitle">JSON-FIRST ENTRANCE EXAM TOOLING</p>
          <div className="brand-meta">
            <span>{library.total} files</span>
            <span>{activeExam ? `rev ${activeExam.revision}` : "idle"}</span>
          </div>
        </div>

        <section className="sidebar-section">
          <p className="sidebar-section__title">Workbench</p>
          {EDITOR_TABS.map((item) => (
            <button
              key={item}
              type="button"
              className={`nav-pill ${tab === item ? "nav-pill--active" : ""}`}
              onClick={() => setTab(item)}
            >
              <strong>{TAB_META[item].label}</strong>
              <span>{TAB_META[item].hint}</span>
            </button>
          ))}
        </section>

        <section className="sidebar-section">
          <p className="sidebar-section__title">Open File</p>
          <div className="sidebar-file-card">
            <strong>{activeFileLabel}</strong>
            <span>
              {activeExam
                ? `${formatLabel(activeExam.subject)} • ${formatLabel(activeExam.stream)} • ${activeExam.ethiopianYear} • ${formatLabel(activeExam.metadata.status)}`
                : "Select an exam from Explorer or import a file."}
            </span>
          </div>
        </section>

        <section className="sidebar-section">
          <p className="sidebar-section__title">Explorer</p>
          <div className="year-tree">
            {library.groups.map((group) => {
              const expanded = expandedYears.includes(group.year);
              return (
                <div key={group.year} className={`year-tree__group ${expanded ? "year-tree__group--expanded" : ""}`}>
                  <button type="button" className="year-tree__toggle" onClick={() => toggleYearGroup(group.year)}>
                    <strong>{group.year}</strong>
                    <span>{countGroupedItems(group)} exams</span>
                  </button>

                  {expanded ? (
                    <div className="year-tree__subjects">
                      {group.subjects.map((subjectGroup) => (
                        <div key={`${group.year}-${subjectGroup.subject}`} className="year-tree__subject">
                          <p className="year-tree__subject-title">{formatLabel(subjectGroup.subject)}</p>
                          <div className="year-tree__items">
                            {subjectGroup.items.map((exam) => (
                              <button
                                key={exam.id}
                                type="button"
                                className="year-tree__item"
                                onClick={() => void openExam(exam.id)}
                              >
                                <strong>{exam.title}</strong>
                                <span>
                                  {formatLabel(exam.stream)} • {exam.questionCount} questions
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
            {library.groups.length === 0 ? <p className="sidebar-muted">No exam files yet.</p> : null}
          </div>
        </section>

        <div className="sidebar-actions">
          <button type="button" className="primary-button" onClick={() => void createExam()}>
            + Create New Exam
          </button>
          <button type="button" className="secondary-button" onClick={triggerImport}>
            Import Exam File
          </button>
        </div>
      </aside>

      <main className="workspace">
        <header className="topbar">
          <div className="search-shell">
            <span className="search-shell__hint">Quick Open</span>
            <input
              className="search-input"
              placeholder="Search files, years, subjects, or prompt text..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>

          <nav className="top-nav">
            {EDITOR_TABS.map((item) => (
              <button
                key={item}
                type="button"
                className={`top-nav__item ${tab === item ? "top-nav__item--active" : ""}`}
                onClick={() => setTab(item)}
              >
                {TAB_META[item].label}
              </button>
            ))}
          </nav>

          <div className="top-actions">
            <button type="button" className="ghost-button" onClick={() => void saveExam()} disabled={!activeExam || !dirty || busy}>
              Save
            </button>
            <button type="button" className="ghost-button" onClick={triggerReplace} disabled={!activeExam || busy}>
              Import JSON
            </button>
            <button type="button" className="ghost-button" onClick={() => void openAiTools()} disabled={!activeExam || busy}>
              AI Tools
            </button>
            <button
              type="button"
              className="ghost-button"
              onClick={() => activeExam && openExamView(activeExam.id)}
              disabled={!activeExam}
            >
              View
            </button>
            <button
              type="button"
              className="ghost-button"
              onClick={exportExamPackage}
              disabled={!activeExam || busy}
            >
              Export Exam
            </button>
            <button
              type="button"
              className="primary-button primary-button--dark"
              onClick={exportExamBatch}
              disabled={!activeExam || filteredQuestions.length === 0}
            >
              Export Batch
            </button>
            <button
              type="button"
              className="mini-button mini-button--danger"
              onClick={() => activeExam && void deleteExamRecord(activeExam.id)}
              disabled={!activeExam || busy}
            >
              Delete
            </button>
          </div>
        </header>

        <section className={`status-banner status-banner--${statusTone}`}>
          <span className="status-banner__message">{statusMessage}</span>
          <small className="status-banner__meta">
            {activeExam ? `${activeFileLabel} • updated ${formatDate(activeExam.updatedAt)}` : activeTabMeta.label}
          </small>
        </section>

        {tab === "library" ? (
          <section className="canvas">
            <div className="hero-card">
              <div className="hero-card__icon">JSON</div>
              <h1>Exam JSON Workspace</h1>
              <p>
                Work with exam files the way you would work with source code: browse the explorer, filter the workspace,
                open one file into the editor, then iterate on questions, resources, formulas, and AI handoff batches.
              </p>

              <div className="hero-card__actions">
                <button type="button" className="action-card" onClick={() => setTab("editor")}>
                  <strong>Open the editor</strong>
                  <span>Jump into the active file and continue editing the current exam document.</span>
                </button>
                <button type="button" className="action-card" onClick={triggerImport}>
                  <strong>Import exam package</strong>
                  <span>Bring in a full exported exam file, including bundled local images, and open it immediately.</span>
                </button>
              </div>

              <div className="stats-strip">
                <div>
                  <strong>{library.total}</strong>
                  <span>Exam files</span>
                </div>
                <div>
                  <strong>{sumCounts(library.items, "questionCount")}</strong>
                  <span>Questions on page</span>
                </div>
                <div>
                  <strong>{sumCounts(library.items, "resourceCount")}</strong>
                  <span>Resources on page</span>
                </div>
                <div>
                  <strong>{sumCounts(library.items, "formulaCount") + sumCounts(library.items, "imageCount")}</strong>
                    <span>Rich media blocks</span>
                  </div>
                </div>
              </div>

            <section className="library-panel">
              <div className="section-heading section-heading--wrap">
                <div>
                  <p className="eyebrow">Explorer</p>
                  <h2>Manage workspace files</h2>
                </div>
                <div className="filter-row">
                  <select className="editor-input" value={stream} onChange={(event) => setStream(event.target.value)}>
                    <option value="all">All streams</option>
                    {library.facets.streams.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                  <select className="editor-input" value={subject} onChange={(event) => setSubject(event.target.value)}>
                    <option value="all">All subjects</option>
                    {library.facets.subjects.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                  <select className="editor-input" value={year} onChange={(event) => setYear(event.target.value)}>
                    <option value="all">All years</option>
                    {library.facets.years.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="exam-table">
                <div className="exam-table__header">
                  <span>Title</span>
                  <span>Year</span>
                  <span>Stream</span>
                  <span>Subject</span>
                  <span>Questions</span>
                  <span>Updated</span>
                  <span />
                </div>

                {library.items.map((exam) => (
                  <div key={exam.id} className="exam-table__row">
                    <div>
                      <strong>{exam.title}</strong>
                      <small>Revision {exam.revision}</small>
                    </div>
                    <span>{exam.ethiopianYear}</span>
                    <span>{exam.stream}</span>
                    <span>{exam.subject}</span>
                    <span>{exam.questionCount}</span>
                    <span>{formatDate(exam.updatedAt)}</span>
                    <div className="exam-table__actions">
                      <button type="button" className="inline-chip" onClick={() => void openExam(exam.id)}>
                        Open
                      </button>
                      <button type="button" className="inline-chip" onClick={() => openExamView(exam.id)}>
                        View
                      </button>
                      <button type="button" className="inline-chip inline-chip--danger" onClick={() => void deleteExamRecord(exam.id)}>
                        Delete
                      </button>
                    </div>
                  </div>
                ))}

              {library.items.length === 0 ? (
                  <div className="empty-panel">
                    <h3>No exams match the current filter</h3>
                    <p>Change the explorer filters, reset the query, or import another exam file.</p>
                  </div>
                ) : null}
              </div>

              <div className="pagination-row">
                <button
                  type="button"
                  className="mini-button"
                  disabled={library.page <= 1 || busy}
                  onClick={() => {
                    const nextPage = Math.max(1, library.page - 1);
                    setPage(nextPage);
                    void loadLibrary(nextPage);
                  }}
                >
                  Previous
                </button>
                <span>
                  Page {library.page} of {library.totalPages}
                </span>
                <button
                  type="button"
                  className="mini-button"
                  disabled={library.page >= library.totalPages || busy}
                  onClick={() => {
                    const nextPage = Math.min(library.totalPages, library.page + 1);
                    setPage(nextPage);
                    void loadLibrary(nextPage);
                  }}
                >
                  Next
                </button>
              </div>
            </section>
          </section>
        ) : null}

        {tab === "editor" ? (
          <section className="canvas">
            {!activeExam ? (
              <div className="empty-panel empty-panel--large">
                <h2>No file open</h2>
                <p>Select an exam from Explorer or import one file to start editing.</p>
              </div>
            ) : (
              <div className="editor-layout">
                <div className="editor-top-grid">
                  <section className="panel">
                    <div className="section-heading">
                      <div>
                        <p className="eyebrow">Exam metadata</p>
                        <h2>{activeExam.title}</h2>
                      </div>
                    </div>

                    <div className="form-grid">
                      <label className="field">
                        <span>Title</span>
                        <input
                          className="editor-input"
                          value={activeExam.title}
                          onChange={(event) =>
                            patchExam((draft) => {
                              draft.title = event.target.value;
                            })
                          }
                        />
                      </label>
                      <label className="field">
                        <span>Ethiopian year</span>
                        <input
                          className="editor-input"
                          value={activeExam.ethiopianYear}
                          onChange={(event) =>
                            patchExam((draft) => {
                              draft.ethiopianYear = event.target.value;
                            })
                          }
                        />
                      </label>
                      <label className="field">
                        <span>Stream</span>
                        <input
                          className="editor-input"
                          value={activeExam.stream}
                          onChange={(event) =>
                            patchExam((draft) => {
                              draft.stream = event.target.value;
                            })
                          }
                        />
                      </label>
                      <label className="field">
                        <span>Subject</span>
                        <input
                          className="editor-input"
                          value={activeExam.subject}
                          onChange={(event) =>
                            patchExam((draft) => {
                              draft.subject = event.target.value;
                            })
                          }
                        />
                      </label>
                      <label className="field">
                        <span>Status</span>
                        <select
                          className="editor-input"
                          value={activeExam.metadata.status}
                          onChange={(event) =>
                            patchExam((draft) => {
                              draft.metadata.status = event.target.value as ExamDocument["metadata"]["status"];
                            })
                          }
                        >
                          <option value="draft">Draft</option>
                          <option value="published">Published</option>
                          <option value="archived">Archived</option>
                        </select>
                      </label>
                      <label className="field field--full">
                        <span>Notes</span>
                        <textarea
                          className="editor-textarea"
                          rows={4}
                          value={activeExam.metadata.notes.join("\n")}
                          onChange={(event) =>
                            patchExam((draft) => {
                              draft.metadata.notes = event.target.value.split(/\r?\n/).filter(Boolean);
                            })
                          }
                        />
                      </label>
                    </div>

                    <div className="summary-chip-row summary-chip-row--compact">
                      <span className="summary-chip">{activeExam.questions.length} questions</span>
                      <span className="summary-chip">{activeExam.resources.length} resources</span>
                      <span className="summary-chip">{formatLabel(activeExam.metadata.status)}</span>
                      <span className="summary-chip">Revision {activeExam.revision}</span>
                    </div>
                  </section>

                  <section className="panel">
                    <div className="section-heading">
                      <div>
                        <p className="eyebrow">Reference resources</p>
                        <h2>Shared material</h2>
                      </div>
                      <button type="button" className="inline-chip" onClick={addResource}>
                        + resource
                      </button>
                    </div>

                    <div className="resource-stack">
                      {activeExam.resources.map((resource) => (
                        <ResourceCard
                          key={resource.id}
                          examId={activeExam.id}
                          resource={resource}
                          isExpanded={expandedResourceId === resource.id}
                          onEdit={() => setExpandedResourceId(resource.id)}
                          onCollapse={() => setExpandedResourceId(null)}
                          onChange={(nextResource) =>
                            patchExam((draft) => {
                              const resourceIndex = draft.resources.findIndex((item) => item.id === resource.id);
                              if (resourceIndex >= 0) {
                                draft.resources[resourceIndex] = nextResource;
                              }
                            })
                          }
                          onDelete={() => {
                            patchExam((draft) => {
                              draft.resources = draft.resources.filter((item) => item.id !== resource.id);
                            });
                            if (expandedResourceId === resource.id) {
                              setExpandedResourceId(null);
                            }
                          }}
                          onStatus={(tone, message) => {
                            setStatusTone(tone);
                            setStatusMessage(message);
                          }}
                        />
                      ))}

                      {activeExam.resources.length === 0 ? (
                        <div className="empty-panel">
                          <h3>No shared resources yet</h3>
                          <p>Add passages, formulas, tables, or reference images that support the questions.</p>
                        </div>
                      ) : null}
                    </div>
                  </section>
                </div>

                <section className="panel panel--questions">
                  <div className="section-heading">
                    <div>
                      <p className="eyebrow">Questions</p>
                      <h2>{filteredQuestions.length} matching questions</h2>
                      <p>
                        Reviewing batch {safeQuestionPage} of {questionTotalPages} from {activeExam.questions.length} total questions.
                      </p>
                    </div>
                    <button type="button" className="inline-chip" onClick={addQuestion}>
                      + question
                    </button>
                  </div>

                  <div className="question-controls">
                    <div className="question-controls__filters">
                      {QUESTION_FILTER_DEFINITIONS.map((definition) => {
                        const isActive = questionFilters.includes(definition.key);
                        const count = filterCounts?.[definition.key] ?? 0;

                        return (
                          <button
                            key={definition.key}
                            type="button"
                            className={`filter-chip ${isActive ? "filter-chip--active" : ""}`}
                            onClick={() => toggleQuestionFilter(definition.key)}
                          >
                            <span>{definition.label}</span>
                            <strong>{count}</strong>
                          </button>
                        );
                      })}

                      {questionFilters.length > 0 ? (
                        <button type="button" className="inline-chip" onClick={() => setQuestionFilters([])}>
                          Clear filters
                        </button>
                      ) : null}
                    </div>

                    <div className="question-controls__pagination">
                      <label className="question-controls__select">
                        <span>Batch size</span>
                        <select
                          className="editor-input"
                          value={questionPageSize}
                          onChange={(event) => setQuestionPageSize(Number(event.target.value) || 10)}
                        >
                          {QUESTION_PAGE_SIZE_OPTIONS.map((size) => (
                            <option key={size} value={size}>
                              {size}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="question-controls__pager">
                        <button
                          type="button"
                          className="mini-button"
                          disabled={safeQuestionPage <= 1}
                          onClick={() => setQuestionPage((current) => Math.max(1, current - 1))}
                        >
                          Previous batch
                        </button>
                        <span>
                          {filteredQuestions.length === 0
                            ? "No matching questions"
                            : `Questions ${questionOffset + 1}-${Math.min(
                                questionOffset + questionPageSize,
                                filteredQuestions.length
                              )} of ${filteredQuestions.length}`}
                        </span>
                        <button
                          type="button"
                          className="mini-button"
                          disabled={safeQuestionPage >= questionTotalPages}
                          onClick={() => setQuestionPage((current) => Math.min(questionTotalPages, current + 1))}
                        >
                          Next batch
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="question-workbench">
                    {activeQuestion ? (
                      <QuestionCard
                        key={activeQuestion.id}
                        examId={activeExam.id}
                        question={activeQuestion}
                        totalQuestions={activeExam.questions.length}
                        isExpanded
                        isActive
                        onEdit={() => setExpandedQuestionId(activeQuestion.id)}
                        onCollapse={() => setExpandedQuestionId(null)}
                        onChange={(nextQuestion) =>
                          patchExam((draft) => {
                            const index = draft.questions.findIndex((item) => item.id === activeQuestion.id);
                            if (index >= 0) {
                              draft.questions[index] = nextQuestion;
                            }
                          })
                        }
                        onMoveUp={() =>
                          patchExam((draft) => {
                            const index = draft.questions.findIndex((item) => item.id === activeQuestion.id);
                            if (index <= 0) {
                              return;
                            }
                            [draft.questions[index - 1], draft.questions[index]] = [
                              draft.questions[index],
                              draft.questions[index - 1]
                            ];
                          })
                        }
                        onMoveDown={() =>
                          patchExam((draft) => {
                            const index = draft.questions.findIndex((item) => item.id === activeQuestion.id);
                            if (index < 0 || index === draft.questions.length - 1) {
                              return;
                            }
                            [draft.questions[index], draft.questions[index + 1]] = [
                              draft.questions[index + 1],
                              draft.questions[index]
                            ];
                          })
                        }
                        onDuplicate={() => {
                          const nextQuestion = duplicateExamQuestion(activeQuestion);
                          patchExam((draft) => {
                            const index = draft.questions.findIndex((item) => item.id === activeQuestion.id);
                            if (index >= 0) {
                              draft.questions.splice(index + 1, 0, nextQuestion);
                            }
                          });
                          setExpandedQuestionId(nextQuestion.id);
                        }}
                        onDelete={() => {
                          const currentIndex = activeExam.questions.findIndex((item) => item.id === activeQuestion.id);
                          const fallbackQuestion = activeExam.questions[currentIndex + 1] ?? activeExam.questions[currentIndex - 1] ?? null;
                          const replacementQuestion = activeExam.questions.length === 1 ? createExamQuestionDraft(0) : null;

                          patchExam((draft) => {
                            draft.questions = draft.questions.filter((item) => item.id !== activeQuestion.id);
                            if (draft.questions.length === 0 && replacementQuestion) {
                              draft.questions.push(replacementQuestion);
                            }
                          });

                          setExpandedQuestionId(fallbackQuestion?.id ?? replacementQuestion?.id ?? null);
                        }}
                        onStatus={(tone, message) => {
                          setStatusTone(tone);
                          setStatusMessage(message);
                        }}
                      />
                    ) : (
                      <div className="question-focus-empty">
                        <p className="eyebrow">Question editor</p>
                        <h3>{filteredQuestions.length === 0 ? "No questions match the current filters" : "Select a question to edit"}</h3>
                        <p>
                          {filteredQuestions.length === 0
                            ? "Change the filters or add another question to build a new export batch."
                            : "Use the compact rows below to open one question at a time."}
                        </p>
                      </div>
                    )}

                    <div className="question-list-panel">
                      <div className="section-heading section-heading--wrap">
                        <div>
                          <p className="eyebrow">Current batch</p>
                          <h3>{questionRows.length} collapsed questions</h3>
                        </div>
                        <p className="question-list-panel__hint">Batch export/import uses this filtered page. Full exam import/export lives in the toolbar.</p>
                      </div>

                      <div className="question-stack question-stack--dense">
                        {questionRows.length > 0 ? (
                          questionRows.map((question) => (
                            <QuestionCard
                              key={question.id}
                              examId={activeExam.id}
                              question={question}
                              totalQuestions={activeExam.questions.length}
                              isExpanded={false}
                              isActive={activeQuestion?.id === question.id}
                              onEdit={() => setExpandedQuestionId(question.id)}
                              onCollapse={() => setExpandedQuestionId(null)}
                              onChange={() => undefined}
                              onMoveUp={() => undefined}
                              onMoveDown={() => undefined}
                              onDuplicate={() => undefined}
                              onDelete={() => undefined}
                              onStatus={() => undefined}
                            />
                          ))
                        ) : (
                          <div className="question-list-panel__empty">No other questions yet. Add a new question to keep building the exam.</div>
                        )}
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            )}
          </section>
        ) : null}

        {tab === "archive" ? (
          <section className="canvas">
            <div className="empty-panel empty-panel--large">
              <h2>Archive view coming next</h2>
              <p>The file model is already in place, so publishing and archive workflows can build on top of the same exam documents.</p>
            </div>
          </section>
        ) : null}

        {tab === "configuration" ? (
          <section className="canvas">
            <section className="panel">
              <div className="section-heading section-heading--wrap">
                <div>
                  <p className="eyebrow">Configuration</p>
                  <h2>Workspace configuration</h2>
                  <p>These shared settings drive the AI Tools copy actions and the optional published-exam sync folder.</p>
                </div>
                <div className="section-heading__actions">
                  <button
                    type="button"
                    className="ghost-button"
                    disabled={configBusy || configDirty || !syncDirectoryConfigured}
                    onClick={() => void syncPublishedPackages()}
                  >
                    Sync published now
                  </button>
                  <button
                    type="button"
                    className="primary-button primary-button--dark"
                    disabled={configBusy || !configDirty}
                    onClick={() => void savePromptConfig()}
                  >
                    Save configuration
                  </button>
                </div>
              </div>

              <div className="form-grid form-grid--single">
                <label className="field field--full">
                  <span>Published sync directory</span>
                  <input
                    className="editor-input"
                    value={editorConfig.publishedSyncDirectory}
                    placeholder="/Users/you/Library/CloudStorage/GoogleDrive-your@email.com/Exams"
                    onChange={(event) =>
                      patchConfig((draft) => {
                        draft.publishedSyncDirectory = event.target.value;
                      })
                    }
                  />
                  <small>
                    Point this at a folder inside Google Drive, Dropbox, OneDrive, iCloud Drive, or another synced location.
                    Published exams are copied there as grouped exam packages when you save.
                  </small>
                </label>

                <label className="field field--full">
                  <span>Polish prompt</span>
                  <textarea
                    className="editor-textarea config-textarea"
                    rows={14}
                    value={editorConfig.polishPrompt}
                    onChange={(event) =>
                      patchConfig((draft) => {
                        draft.polishPrompt = event.target.value;
                      })
                    }
                  />
                </label>

                <label className="field field--full">
                  <span>Answer-check prompt</span>
                  <textarea
                    className="editor-textarea config-textarea"
                    rows={14}
                    value={editorConfig.answerCheckPrompt}
                    onChange={(event) =>
                      patchConfig((draft) => {
                        draft.answerCheckPrompt = event.target.value;
                      })
                    }
                  />
                </label>
              </div>
            </section>
          </section>
        ) : null}

        <footer className="status-strip">
          <span className="status-strip__item">
            <strong>{busy || configBusy ? "SYNC" : "READY"}</strong>
          </span>
          <span className="status-strip__item">{activeTabMeta.label}</span>
          <span className="status-strip__item">{activeFileLabel}</span>
          <span className="status-strip__item">
            {activeExam ? `${filteredQuestions.length} questions • batch ${safeQuestionPage}/${questionTotalPages}` : `${library.total} files`}
          </span>
        </footer>
      </main>

      <AiToolsDialog
        exam={activeExam}
        open={aiToolsOpen}
        config={editorConfig}
        batchQuestions={pagedQuestions}
        filteredQuestionCount={filteredQuestions.length}
        questionPage={safeQuestionPage}
        questionPageSize={questionPageSize}
        questionTotalPages={questionTotalPages}
        questionFilters={questionFilters}
        importing={busy}
        onClose={() => setAiToolsOpen(false)}
        onImportPolishedJson={importPolishedJson}
        onStatus={(tone, message) => {
          setStatusTone(tone);
          setStatusMessage(message);
        }}
      />
    </div>
  );
}
