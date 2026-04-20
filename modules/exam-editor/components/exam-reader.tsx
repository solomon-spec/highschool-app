"use client";

import { useState } from "react";

import { ContentRenderer } from "./content-renderer";
import { plainTextFromContent, type ExamDocument, type ExamQuestion, type ExamResource } from "../lib/exam-format";

type ExamReaderProps = {
  exam: ExamDocument;
};

function formatLabel(value: string): string {
  return value
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function inferResourceQuestionStart(resource: ExamResource): number | null {
  if (resource.role === "intro") {
    return 1;
  }

  const text = plainTextFromContent(resource.content);
  const patterns = [
    /\b(?:questions?|items?)\s+(\d+)\s*[-–]\s*(\d+)/i,
    /\b(?:questions?|items?)\s+(\d+)\s*(?:and|&)\s*(\d+)/i,
    /\b(?:for\s+)?(?:question|item)\s+(\d+)/i
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      return Number(match[1]);
    }
  }

  return null;
}

function buildResourceFlow(resources: ExamResource[], questions: ExamQuestion[]) {
  const beforeQuestion = new Map<number, ExamResource[]>();
  const trailing: ExamResource[] = [];

  for (const resource of resources) {
    const start = inferResourceQuestionStart(resource);
    if (start && questions.some((question) => question.number === start)) {
      const bucket = beforeQuestion.get(start) ?? [];
      bucket.push(resource);
      beforeQuestion.set(start, bucket);
      continue;
    }

    if (resource.role === "intro" && questions[0]) {
      const bucket = beforeQuestion.get(questions[0].number) ?? [];
      bucket.push(resource);
      beforeQuestion.set(questions[0].number, bucket);
      continue;
    }

    trailing.push(resource);
  }

  return { beforeQuestion, trailing };
}

export function ExamReader({ exam }: ExamReaderProps) {
  const [revealedAll, setRevealedAll] = useState(false);
  const [revealedQuestionIds, setRevealedQuestionIds] = useState<string[]>([]);
  const resourceFlow = buildResourceFlow(exam.resources, exam.questions);

  function isQuestionRevealed(questionId: string) {
    return revealedAll || revealedQuestionIds.includes(questionId);
  }

  function toggleQuestion(questionId: string) {
    setRevealedQuestionIds((current) =>
      current.includes(questionId) ? current.filter((id) => id !== questionId) : [...current, questionId]
    );
  }

  return (
    <div className="exam-reader">
      <header className="exam-reader__header">
        <div>
          <p className="eyebrow">Exam view</p>
          <h1>{exam.title}</h1>
          <p className="exam-reader__meta">
            {formatLabel(exam.subject)} • {formatLabel(exam.stream)} • {exam.ethiopianYear} • {exam.questions.length} questions
          </p>
        </div>

        <div className="exam-reader__actions">
          <button type="button" className="ghost-button" onClick={() => setRevealedAll((current) => !current)}>
            {revealedAll ? "Hide answers" : "Reveal answers"}
          </button>
          <a className="primary-button primary-button--dark" href="/">
            Back to editor
          </a>
        </div>
      </header>

      <main className="exam-reader__body">
        {exam.questions.map((question) => {
          const relatedResources = resourceFlow.beforeQuestion.get(question.number) ?? [];
          const revealed = isQuestionRevealed(question.id);

          return (
            <div key={question.id} className="exam-reader__segment">
              {relatedResources.map((resource) => (
                <section key={resource.id} className="reader-resource">
                  <div className="reader-resource__header">
                    <p className="eyebrow">{resource.role}</p>
                    <h2>{resource.title}</h2>
                  </div>
                  <ContentRenderer content={resource.content} compact />
                </section>
              ))}

              <article className="reader-question">
                <div className="reader-question__header">
                  <div>
                    <p className="eyebrow">Question {question.number}</p>
                    <h2>{question.answerKey ? `Correct answer: ${question.answerKey}` : "Answer not set"}</h2>
                  </div>

                  <button type="button" className="inline-chip" onClick={() => toggleQuestion(question.id)}>
                    {revealed ? "Hide" : "Reveal"}
                  </button>
                </div>

                <ContentRenderer content={question.stem} compact />

                <div className="reader-question__choices">
                  {question.choices.map((choice) => (
                    <div
                      key={choice.id}
                      className={`reader-choice ${
                        revealed && question.answerKey === choice.key ? "reader-choice--correct" : ""
                      }`}
                    >
                      <div className="reader-choice__key">{choice.key}</div>
                      <ContentRenderer content={choice.content} compact />
                    </div>
                  ))}
                </div>

                {revealed ? (
                  <section className="reader-question__explanation">
                    <p className="eyebrow">Explanation</p>
                    <ContentRenderer content={question.explanation} compact />
                  </section>
                ) : null}
              </article>
            </div>
          );
        })}

        {resourceFlow.trailing.length > 0 ? (
          <section className="reader-resource reader-resource--trailing">
            <div className="reader-resource__header">
              <p className="eyebrow">Additional resources</p>
              <h2>Remaining shared material</h2>
            </div>

            <div className="reader-resource__stack">
              {resourceFlow.trailing.map((resource) => (
                <article key={resource.id} className="reader-resource__item">
                  <h3>{resource.title}</h3>
                  <ContentRenderer content={resource.content} compact />
                </article>
              ))}
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}
