"use client";

import { BlockEditor } from "./block-editor";
import { createExamChoiceDraft, plainTextFromContent, type ExamQuestion } from "../lib/exam-format";

type QuestionCardProps = {
  examId: string;
  question: ExamQuestion;
  totalQuestions: number;
  isExpanded: boolean;
  isActive?: boolean;
  onEdit: () => void;
  onCollapse: () => void;
  onChange: (question: ExamQuestion) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onStatus: (tone: "neutral" | "success" | "warning", message: string) => void;
};

function rekeyChoices(question: ExamQuestion): ExamQuestion {
  const choices = question.choices.map((choice, index) => ({
    ...choice,
    key: String.fromCharCode(65 + index)
  }));

  return {
    ...question,
    choices,
    answerKey: choices.some((choice) => choice.key === question.answerKey) ? question.answerKey : ""
  };
}

function countBlockType(question: ExamQuestion, type: "image" | "table" | "formula" | "list" | "html"): number {
  return (
    question.stem.blocks.filter((block) => block.type === type).length +
    question.explanation.blocks.filter((block) => block.type === type).length +
    question.choices.reduce(
      (total, choice) => total + choice.content.blocks.filter((block) => block.type === type).length,
      0
    )
  );
}

function formatQuestionNumber(value: number): string {
  return `Q${String(value).padStart(2, "0")}`;
}

function explanationSummary(question: ExamQuestion): string {
  return plainTextFromContent(question.explanation) || "No explanation yet.";
}

function richIndicators(question: ExamQuestion): string[] {
  const indicators: string[] = [];

  if (countBlockType(question, "image") > 0) {
    indicators.push("Image");
  }
  if (countBlockType(question, "formula") > 0) {
    indicators.push("Formula");
  }
  if (countBlockType(question, "table") > 0) {
    indicators.push("Table");
  }
  if (countBlockType(question, "list") > 0) {
    indicators.push("List");
  }
  if (countBlockType(question, "html") > 0) {
    indicators.push("HTML");
  }

  return indicators;
}

export function QuestionCard({
  examId,
  question,
  totalQuestions,
  isExpanded,
  isActive = false,
  onEdit,
  onCollapse,
  onChange,
  onMoveUp,
  onMoveDown,
  onDuplicate,
  onDelete,
  onStatus
}: QuestionCardProps) {
  const preview = plainTextFromContent(question.stem) || "No question prompt yet.";
  const explanationPreview = explanationSummary(question);
  const indicators = richIndicators(question);

  if (!isExpanded) {
    return (
      <article className={`question-row ${isActive ? "question-row--active" : ""}`}>
        <div className="question-row__top">
          <div className="question-row__identity">
            <span className="question-row__number">{formatQuestionNumber(question.number)}</span>
            <div className="question-row__copy">
              <h3>{preview}</h3>
              <div className="question-row__meta">
                <span className="summary-chip">{question.choices.length} choices</span>
                <span className="summary-chip">
                  {question.answerKey ? `Correct: ${question.answerKey}` : "Answer unset"}
                </span>
                {indicators.map((indicator) => (
                  <span key={indicator} className="summary-chip summary-chip--soft">
                    {indicator}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="question-row__actions">
            {isActive ? <span className="question-row__state">Editing</span> : null}
            <button type="button" className="inline-chip" onClick={onEdit}>
              {isActive ? "Focus" : "Edit"}
            </button>
          </div>
        </div>

        <div className="question-row__body">
          <div className="question-row__choices">
            {question.choices.map((choice) => {
              const choicePreview = plainTextFromContent(choice.content) || `Choice ${choice.key}`;
              const isCorrect = question.answerKey === choice.key;

              return (
                <div
                  key={choice.id}
                  className={`question-choice-preview ${isCorrect ? "question-choice-preview--correct" : ""}`}
                >
                  <span className="question-choice-preview__key">{choice.key}</span>
                  <p>{choicePreview}</p>
                </div>
              );
            })}
          </div>

          <div className="question-row__explanation">
            <span className="eyebrow">Explanation</span>
            <p>{explanationPreview}</p>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="question-editor-card">
      <div className="question-editor-card__toolbar">
        <div className="question-editor-card__identity">
          <span className="question-editor-card__number">{formatQuestionNumber(question.number)}</span>
          <span className="question-editor-card__type">Multiple choice</span>
        </div>

        <div className="question-editor-card__actions">
          <button type="button" className="mini-button" onClick={onCollapse}>
            Done
          </button>
          <button type="button" className="mini-button" onClick={onMoveUp} disabled={question.number === 1}>
            Up
          </button>
          <button
            type="button"
            className="mini-button"
            onClick={onMoveDown}
            disabled={question.number === totalQuestions}
          >
            Down
          </button>
          <button type="button" className="mini-button" onClick={onDuplicate}>
            Copy
          </button>
          <button type="button" className="mini-button mini-button--danger" onClick={onDelete}>
            Delete
          </button>
        </div>
      </div>

      <div className="question-editor-card__section">
        <BlockEditor
          examId={examId}
          label="Question prompt"
          content={question.stem}
          onChange={(stem) => onChange({ ...question, stem })}
          rows={3}
          compact
          showHint={false}
          placeholder="Write the full question prompt."
          onStatus={onStatus}
        />
      </div>

      <section className="question-editor-card__section">
        <div className="question-editor-card__section-head">
          <div>
            <p className="eyebrow">Choices</p>
            <h4>Answer options</h4>
          </div>
          <button
            type="button"
            className="inline-chip"
            onClick={() =>
              onChange(
                rekeyChoices({
                  ...question,
                  choices: [...question.choices, createExamChoiceDraft(question.choices.length)]
                })
              )
            }
          >
            + choice
          </button>
        </div>

        <div className="choice-stack choice-stack--editor">
          {question.choices.map((choice) => (
            <section key={choice.id} className="choice-editor-row">
              <div className="choice-editor-row__key">{choice.key}</div>

              <div className="choice-editor-row__body">
                <div className="choice-editor-row__top">
                  <label className="answer-toggle">
                    <input
                      type="radio"
                      name={`answer-${question.id}`}
                      checked={question.answerKey === choice.key}
                      onChange={() => onChange({ ...question, answerKey: choice.key })}
                    />
                    Correct answer
                  </label>

                  <button
                    type="button"
                    className="mini-button mini-button--danger"
                    onClick={() => {
                      if (question.choices.length <= 2) {
                        return;
                      }

                      onChange(
                        rekeyChoices({
                          ...question,
                          choices: question.choices.filter((candidate) => candidate.id !== choice.id)
                        })
                      );
                    }}
                    disabled={question.choices.length <= 2}
                  >
                    Remove
                  </button>
                </div>

                <BlockEditor
                  examId={examId}
                  label={`Choice ${choice.key}`}
                  content={choice.content}
                  onChange={(content) =>
                    onChange({
                      ...question,
                      choices: question.choices.map((candidate) =>
                        candidate.id === choice.id ? { ...candidate, content } : candidate
                      )
                    })
                  }
                  rows={2}
                  compact
                  showLabel={false}
                  showHint={false}
                  placeholder={`Write choice ${choice.key}.`}
                  onStatus={onStatus}
                />
              </div>
            </section>
          ))}
        </div>
      </section>

      <section className="question-editor-card__section">
        <div className="question-editor-card__section-head">
          <div>
            <p className="eyebrow">Explanation</p>
            <h4>Pedagogical explanation</h4>
          </div>
        </div>

        <BlockEditor
          examId={examId}
          label="Pedagogical explanation"
          content={question.explanation}
          onChange={(explanation) => onChange({ ...question, explanation })}
          rows={2}
          compact
          showLabel={false}
          showHint={false}
          placeholder="Add the explanation, rationale, or teaching note."
          onStatus={onStatus}
        />
      </section>
    </article>
  );
}
