"use client";

import { useEffect, useMemo, useState } from "react";

import { buildAnswerCheckPayload, buildAnswerCheckRequest, buildPolishRequest, type AnswerCheckScope } from "../lib/ai-tools";
import { copyTextToClipboard } from "../lib/clipboard";
import { type EditorConfig } from "../lib/editor-config";
import { type ExamDocument, type ExamQuestion } from "../lib/exam-format";
import { type QuestionFilterKey } from "../lib/question-batches";

type StatusTone = "neutral" | "success" | "warning";

type AiToolsDialogProps = {
  exam: ExamDocument | null;
  open: boolean;
  config: EditorConfig;
  batchQuestions: ExamQuestion[];
  filteredQuestionCount: number;
  questionPage: number;
  questionPageSize: number;
  questionTotalPages: number;
  questionFilters: QuestionFilterKey[];
  importing: boolean;
  onClose: () => void;
  onImportPolishedJson: (value: string) => Promise<boolean>;
  onStatus: (tone: StatusTone, message: string) => void;
};

export function AiToolsDialog({
  exam,
  open,
  config,
  batchQuestions,
  filteredQuestionCount,
  questionPage,
  questionPageSize,
  questionTotalPages,
  questionFilters,
  importing,
  onClose,
  onImportPolishedJson,
  onStatus
}: AiToolsDialogProps) {
  const [pastedJson, setPastedJson] = useState("");
  const [answerCheckScope, setAnswerCheckScope] = useState<AnswerCheckScope>("batch");
  const [fallbackCopyLabel, setFallbackCopyLabel] = useState("");
  const [fallbackCopyText, setFallbackCopyText] = useState("");

  useEffect(() => {
    if (open) {
      return;
    }

    setPastedJson("");
    setAnswerCheckScope("batch");
    setFallbackCopyLabel("");
    setFallbackCopyText("");
  }, [open]);

  const polishRequest = useMemo(() => {
    if (!exam || batchQuestions.length === 0) {
      return "";
    }

    return buildPolishRequest({
      prompt: config.polishPrompt,
      exam,
      questions: batchQuestions,
      page: questionPage,
      pageSize: questionPageSize,
      total: filteredQuestionCount,
      totalPages: questionTotalPages,
      filters: questionFilters
    });
  }, [batchQuestions, config.polishPrompt, exam, filteredQuestionCount, questionFilters, questionPage, questionPageSize, questionTotalPages]);

  const answerCheckPayload = useMemo(() => {
    if (!exam) {
      return null;
    }

    const questions = answerCheckScope === "exam" ? exam.questions : batchQuestions;
    return buildAnswerCheckPayload({
      exam,
      scope: answerCheckScope,
      questions,
      page: answerCheckScope === "batch" ? questionPage : undefined,
      pageSize: answerCheckScope === "batch" ? questionPageSize : undefined,
      total: answerCheckScope === "batch" ? filteredQuestionCount : undefined,
      totalPages: answerCheckScope === "batch" ? questionTotalPages : undefined,
      filters: answerCheckScope === "batch" ? questionFilters : undefined
    });
  }, [answerCheckScope, batchQuestions, exam, filteredQuestionCount, questionFilters, questionPage, questionPageSize, questionTotalPages]);

  const answerCheckRequest = useMemo(() => {
    if (!answerCheckPayload) {
      return "";
    }

    return buildAnswerCheckRequest(config.answerCheckPrompt, answerCheckPayload);
  }, [answerCheckPayload, config.answerCheckPrompt]);

  if (!open || !exam) {
    return null;
  }

  async function handleCopy(label: string, text: string) {
    const result = await copyTextToClipboard(text);
    if (result.ok) {
      setFallbackCopyLabel("");
      setFallbackCopyText("");
      onStatus("success", `${label} copied to the clipboard.`);
      return;
    }

    setFallbackCopyLabel(label);
    setFallbackCopyText(text);
    onStatus("warning", `${label} could not be copied automatically. Use the fallback box below.`);
  }

  const checkActionsDisabled = answerCheckScope === "batch" ? batchQuestions.length === 0 : !answerCheckPayload;

  async function handleImport() {
    if (!pastedJson.trim()) {
      onStatus("warning", "Paste the polished JSON before importing it.");
      return;
    }

    const imported = await onImportPolishedJson(pastedJson);
    if (imported) {
      setPastedJson("");
      setFallbackCopyLabel("");
      setFallbackCopyText("");
      onClose();
    }
  }

  return (
    <div className="ai-tools-overlay" role="presentation" onClick={onClose}>
      <section
        className="ai-tools-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-tools-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="ai-tools-dialog__header">
          <div>
            <p className="eyebrow">AI tools</p>
            <h2 id="ai-tools-title">Manual website handoff for polishing and answer checks</h2>
            <p className="ai-tools-dialog__copy">
              Copy a prepared request, open Google AI Studio or another LLM site, then paste the returned JSON back here.
            </p>
          </div>
          <button type="button" className="mini-button" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="ai-tools-grid">
          <section className="ai-tools-card">
            <div className="section-heading section-heading--wrap">
              <div>
                <p className="eyebrow">Polish with AI Studio</p>
                <h3>Current filtered batch</h3>
              </div>
              <div className="summary-chip-row summary-chip-row--compact">
                <span className="summary-chip">{batchQuestions.length} questions in batch</span>
                <span className="summary-chip">Page {questionPage}</span>
              </div>
            </div>

            <div className="ai-tools-meta">
              <p>
                This request targets the current filtered page only. Related shared resources are included as readable context before
                the `exam-batch/v1` JSON.
              </p>
            </div>

            <div className="ai-tools-card__actions">
              <button
                type="button"
                className="ghost-button"
                disabled={batchQuestions.length === 0}
                onClick={() => void handleCopy("Polish request", polishRequest)}
              >
                Copy polish request
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={() => {
                  window.open("https://aistudio.google.com/", "_blank", "noopener,noreferrer");
                  onStatus("neutral", "Opened Google AI Studio in a new tab.");
                }}
              >
                Open AI Studio
              </button>
            </div>

            <label className="field field--full">
              <span>Paste polished JSON</span>
              <textarea
                className="editor-textarea ai-tools-textarea"
                rows={12}
                placeholder="Paste raw JSON or one fenced ```json block from AI Studio."
                value={pastedJson}
                onChange={(event) => setPastedJson(event.target.value)}
              />
            </label>

            <div className="ai-tools-card__actions">
              <button
                type="button"
                className="primary-button primary-button--dark"
                disabled={importing || !pastedJson.trim()}
                onClick={() => void handleImport()}
              >
                Import polished JSON
              </button>
            </div>
          </section>

          <section className="ai-tools-card">
            <div className="section-heading section-heading--wrap">
              <div>
                <p className="eyebrow">Check answers</p>
                <h3>Simplified verification export</h3>
              </div>
              <label className="ai-tools-scope">
                <span>Scope</span>
                <select
                  className="editor-input"
                  value={answerCheckScope}
                  onChange={(event) => setAnswerCheckScope(event.target.value as AnswerCheckScope)}
                >
                  <option value="batch">Current batch</option>
                  <option value="exam">Whole exam</option>
                </select>
              </label>
            </div>

            <div className="ai-tools-meta">
              <p>
                The check export flattens rich blocks into readable text and includes the current answer for each question.
              </p>
            </div>

            <div className="ai-tools-card__actions">
              <button
                type="button"
                className="ghost-button"
                disabled={checkActionsDisabled || !answerCheckRequest}
                onClick={() => void handleCopy("Answer-check request", answerCheckRequest)}
              >
                Copy check request
              </button>
              <button
                type="button"
                className="ghost-button"
                disabled={checkActionsDisabled || !answerCheckPayload}
                onClick={() => void handleCopy("Answer-check JSON", JSON.stringify(answerCheckPayload, null, 2))}
              >
                Copy check JSON only
              </button>
            </div>
          </section>
        </div>

        {fallbackCopyText ? (
          <section className="ai-tools-fallback">
            <div className="section-heading section-heading--wrap">
              <div>
                <p className="eyebrow">Manual copy fallback</p>
                <h3>{fallbackCopyLabel}</h3>
              </div>
              <button
                type="button"
                className="mini-button"
                onClick={() => {
                  setFallbackCopyLabel("");
                  setFallbackCopyText("");
                }}
              >
                Clear
              </button>
            </div>

            <textarea className="editor-textarea ai-tools-textarea ai-tools-textarea--readonly" rows={10} readOnly value={fallbackCopyText} />
          </section>
        ) : null}
      </section>
    </div>
  );
}
