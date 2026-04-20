"use client";

import { BlockEditor } from "./block-editor";
import { plainTextFromContent, type ExamResource } from "../lib/exam-format";


type ResourceCardProps = {
  examId: string;
  resource: ExamResource;
  isExpanded: boolean;
  onEdit: () => void;
  onCollapse: () => void;
  onChange: (resource: ExamResource) => void;
  onDelete: () => void;
  onStatus: (tone: "neutral" | "success" | "warning", message: string) => void;
};

export function ResourceCard({
  examId,
  resource,
  isExpanded,
  onEdit,
  onCollapse,
  onChange,
  onDelete,
  onStatus
}: ResourceCardProps) {
  const preview = plainTextFromContent(resource.content) || "No content yet.";

  if (!isExpanded) {
    return (
      <article className="resource-card resource-card--summary">
        <div className="resource-summary__top">
          <div>
            <p className="eyebrow">{resource.role}</p>
            <h3>{resource.title}</h3>
          </div>
          <button type="button" className="inline-chip" onClick={onEdit}>
            Edit
          </button>
        </div>
        <p className="resource-summary__preview">{preview}</p>
      </article>
    );
  }

  return (
    <article className="resource-card resource-card--expanded">
      <div className="resource-card__top">
        <div className="resource-card__title-row">
          <input
            className="editor-input"
            value={resource.title}
            onChange={(event) => onChange({ ...resource, title: event.target.value })}
          />
          <select
            className="editor-input"
            value={resource.role}
            onChange={(event) => onChange({ ...resource, role: event.target.value as ExamResource["role"] })}
          >
            <option value="intro">Intro</option>
            <option value="shared">Shared</option>
            <option value="reference">Reference</option>
          </select>
        </div>

        <div className="resource-card__actions">
          <button type="button" className="mini-button" onClick={onCollapse}>
            Done
          </button>
          <button type="button" className="mini-button mini-button--danger" onClick={onDelete}>
            Delete
          </button>
        </div>
      </div>

      <BlockEditor
        examId={examId}
        label="Resource blocks"
        content={resource.content}
        onChange={(content) => onChange({ ...resource, content })}
        onStatus={onStatus}
      />
    </article>
  );
}
