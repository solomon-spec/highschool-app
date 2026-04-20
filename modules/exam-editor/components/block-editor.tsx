"use client";

import { useEffect, useState } from "react";

import {
  createEmptyBlock,
  type BlockType,
  type ContentBlock,
  type ImageBlock,
  type RichContent
} from "../lib/exam-format";

type StatusTone = "neutral" | "success" | "warning";

type BlockEditorProps = {
  examId: string;
  label: string;
  content: RichContent;
  onChange: (content: RichContent) => void;
  rows?: number;
  compact?: boolean;
  placeholder?: string;
  showLabel?: boolean;
  showHint?: boolean;
  onStatus?: (tone: StatusTone, message: string) => void;
};

const BLOCK_TYPES: BlockType[] = ["text", "image", "formula", "table", "list", "html"];

function clipText(value: string, maxLength = 96): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength - 1)}...` : trimmed;
}

function blockSummary(block: ContentBlock): string {
  switch (block.type) {
    case "text":
      return clipText(block.text) || "Empty text block";
    case "image":
      return clipText(block.alt || block.caption || block.url) || "Image block";
    case "formula":
      return clipText(block.latex) || "Empty formula block";
    case "table":
      return block.rows.length > 0 ? `${block.rows.length} table row${block.rows.length === 1 ? "" : "s"}` : "Empty table block";
    case "list":
      return clipText(block.items.filter(Boolean).join(" | ")) || "Empty list block";
    case "html":
      return clipText(block.label || block.html) || "HTML block";
    default:
      return "Content block";
  }
}

function isBlockEmpty(block: ContentBlock): boolean {
  switch (block.type) {
    case "text":
      return !block.text.trim();
    case "image":
      return !block.url.trim() && !block.alt.trim() && !block.caption.trim();
    case "formula":
      return !block.latex.trim() && !block.caption.trim();
    case "table":
      return block.rows.every((row) => row.every((cell) => !cell.trim())) && !block.html.trim() && !block.caption.trim();
    case "list":
      return block.items.every((item) => !item.trim());
    case "html":
      return !block.html.trim() && !block.label.trim();
    default:
      return false;
  }
}

function blockHeading(type: BlockType): string {
  switch (type) {
    case "text":
      return "Text";
    case "image":
      return "Image";
    case "formula":
      return "Formula";
    case "table":
      return "Table";
    case "list":
      return "List";
    case "html":
      return "HTML";
    default:
      return type;
  }
}

function serializeRows(rows: string[][]): string {
  return rows.map((row) => row.join(" | ")).join("\n");
}

function parseRows(raw: string): string[][] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.split("|").map((cell) => cell.trim()))
    .filter((row) => row.some(Boolean));
}

function updateBlockAtIndex(
  content: RichContent,
  blockIndex: number,
  nextBlock: ContentBlock,
  onChange: (content: RichContent) => void
) {
  const nextBlocks = [...content.blocks];
  nextBlocks[blockIndex] = nextBlock;
  onChange({ blocks: nextBlocks });
}

function moveBlock(
  content: RichContent,
  blockIndex: number,
  direction: number,
  onChange: (content: RichContent) => void
) {
  const nextIndex = blockIndex + direction;
  if (nextIndex < 0 || nextIndex >= content.blocks.length) {
    return;
  }

  const nextBlocks = [...content.blocks];
  [nextBlocks[blockIndex], nextBlocks[nextIndex]] = [nextBlocks[nextIndex], nextBlocks[blockIndex]];
  onChange({ blocks: nextBlocks });
}

function replaceBlockType(
  content: RichContent,
  blockIndex: number,
  nextType: BlockType,
  onChange: (content: RichContent) => void
) {
  const current = content.blocks[blockIndex];
  const replacement = createEmptyBlock(nextType);
  replacement.id = current.id;
  updateBlockAtIndex(content, blockIndex, replacement, onChange);
}

function addBlock(content: RichContent, type: BlockType, onChange: (content: RichContent) => void) {
  onChange({ blocks: [...content.blocks, createEmptyBlock(type)] });
}

function toolLabel(type: BlockType): string {
  switch (type) {
    case "text":
      return "T";
    case "image":
      return "Img";
    case "formula":
      return "fx";
    case "table":
      return "Tbl";
    case "list":
      return "Lst";
    case "html":
      return "<>";
    default:
      return type;
  }
}

export function BlockEditor({
  examId,
  label,
  content,
  onChange,
  rows = 4,
  compact = false,
  placeholder,
  showLabel = true,
  showHint = true,
  onStatus
}: BlockEditorProps) {
  const [uploadingBlockId, setUploadingBlockId] = useState<string | null>(null);
  const [expandedBlockIds, setExpandedBlockIds] = useState<string[]>([]);
  const safeContent = content.blocks.length > 0 ? content : { blocks: [createEmptyBlock("text")] };
  const simpleTextOnly = safeContent.blocks.length === 1 && safeContent.blocks[0]?.type === "text";
  const textBlock = simpleTextOnly ? safeContent.blocks[0] : null;
  const hint = simpleTextOnly ? "Text first, rich blocks only when you need them." : `${safeContent.blocks.length} content blocks`;

  useEffect(() => {
    const existingIds = new Set(safeContent.blocks.map((block) => block.id));

    setExpandedBlockIds((current) => {
      const next = new Set(current.filter((id) => existingIds.has(id)));

      if (!simpleTextOnly && safeContent.blocks.length === 1) {
        next.add(safeContent.blocks[0].id);
      }

      for (const block of safeContent.blocks) {
        if (isBlockEmpty(block)) {
          next.add(block.id);
        }
      }

      const nextIds = Array.from(next);
      if (nextIds.length === current.length && nextIds.every((id, index) => id === current[index])) {
        return current;
      }

      return nextIds;
    });
  }, [safeContent.blocks, simpleTextOnly]);

  function toggleBlock(blockId: string) {
    setExpandedBlockIds((current) =>
      current.includes(blockId) ? current.filter((id) => id !== blockId) : [...current, blockId]
    );
  }

  async function uploadImage(blockIndex: number, block: ImageBlock, file: File) {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("examId", examId);
    setUploadingBlockId(block.id);
    onStatus?.("neutral", `Uploading ${file.name}...`);

    try {
      const response = await fetch("/api/tools/exam-editor/assets/upload", {
        method: "POST",
        body: formData
      });
      const payload = (await response.json()) as { message?: string; url?: string };
      if (!response.ok || !payload.url) {
        throw new Error(payload.message || "Could not upload the selected image.");
      }

      updateBlockAtIndex(
        safeContent,
        blockIndex,
        {
          ...block,
          url: payload.url,
          alt: block.alt || file.name.replace(/\.[^.]+$/, "")
        },
        onChange
      );
      onStatus?.("success", `${file.name} stored with the exam assets.`);
    } catch (error) {
      onStatus?.("warning", error instanceof Error ? error.message : "Could not upload the selected image.");
    } finally {
      setUploadingBlockId(null);
    }
  }

  return (
    <section
      className={`block-editor ${compact ? "block-editor--compact" : ""} ${showLabel ? "" : "block-editor--minimal"}`}
    >
      <div className="block-editor__header">
        {showLabel ? (
          <div className="block-editor__label-group">
            <h4>{label}</h4>
            {showHint ? <p className="block-editor__hint">{hint}</p> : null}
          </div>
        ) : null}

        <div className="block-editor__toolbar">
          {BLOCK_TYPES.map((type) => (
            <button
              key={type}
              className="block-tool"
              type="button"
              title={`Add ${type} block`}
              aria-label={`Add ${type} block`}
              onClick={() => addBlock(safeContent, type, onChange)}
            >
              {toolLabel(type)}
            </button>
          ))}
        </div>
      </div>

      {simpleTextOnly ? (
        <div className="block-editor__simple">
          <textarea
            className="editor-textarea block-editor__textarea"
            rows={rows}
            value={textBlock?.type === "text" ? textBlock.text : ""}
            onChange={(event) =>
              textBlock?.type === "text"
                ? updateBlockAtIndex(
                    safeContent,
                    0,
                    { ...textBlock, text: event.target.value },
                    onChange
                  )
                : undefined
            }
            placeholder={placeholder || "Write the content for this field."}
          />
        </div>
      ) : (
        <div className="block-editor__stack">
          {safeContent.blocks.map((block, blockIndex) => {
            const expanded = expandedBlockIds.includes(block.id);

            return (
            <article key={block.id} className={`block-card ${expanded ? "block-card--expanded" : "block-card--collapsed"}`}>
              <div className="block-card__top">
                <div className="block-card__lead">
                  <select
                    className="block-type-select"
                    value={block.type}
                    onChange={(event) =>
                      replaceBlockType(safeContent, blockIndex, event.target.value as BlockType, onChange)
                    }
                  >
                    <option value="text">Text</option>
                    <option value="image">Image</option>
                    <option value="formula">Formula</option>
                    <option value="table">Table</option>
                    <option value="list">List</option>
                    <option value="html">HTML</option>
                  </select>

                  <div className="block-card__summary">
                    <strong>{blockHeading(block.type)}</strong>
                    <p>{blockSummary(block)}</p>
                  </div>
                </div>

                <div className="mini-actions">
                  <button type="button" className="mini-button" onClick={() => moveBlock(safeContent, blockIndex, -1, onChange)}>
                    Up
                  </button>
                  <button type="button" className="mini-button" onClick={() => moveBlock(safeContent, blockIndex, 1, onChange)}>
                    Down
                  </button>
                  {safeContent.blocks.length > 1 ? (
                    <button type="button" className="mini-button" onClick={() => toggleBlock(block.id)}>
                      {expanded ? "Hide" : "Show"}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="mini-button mini-button--danger"
                    onClick={() =>
                      onChange({
                        blocks:
                          safeContent.blocks.length > 1
                            ? safeContent.blocks.filter((item) => item.id !== block.id)
                            : [createEmptyBlock("text")]
                      })
                    }
                  >
                    Delete
                  </button>
                </div>
              </div>

              {expanded ? (
                <div className="block-card__details">
              {block.type === "text" ? (
                <textarea
                  className="editor-textarea"
                  rows={rows}
                  value={block.text}
                  onChange={(event) =>
                    updateBlockAtIndex(safeContent, blockIndex, { ...block, text: event.target.value }, onChange)
                  }
                  placeholder={placeholder || "Write the text for this block."}
                />
              ) : null}

              {block.type === "image" ? (
                <div className="form-grid">
                  <label className="field">
                    <span>Image link</span>
                    <input
                      className="editor-input"
                      value={block.url}
                      onChange={(event) =>
                        updateBlockAtIndex(safeContent, blockIndex, { ...block, url: event.target.value }, onChange)
                      }
                      placeholder="https://..."
                    />
                  </label>
                  <label className="field">
                    <span>Upload local image</span>
                    <input
                      className="editor-input"
                      type="file"
                      accept="image/*"
                      disabled={uploadingBlockId === block.id}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (!file) {
                          return;
                        }

                        void uploadImage(blockIndex, block, file);
                        event.target.value = "";
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Alt text</span>
                    <input
                      className="editor-input"
                      value={block.alt}
                      onChange={(event) =>
                        updateBlockAtIndex(safeContent, blockIndex, { ...block, alt: event.target.value }, onChange)
                      }
                      placeholder="Describe the image"
                    />
                  </label>
                  <label className="field field--full">
                    <span>Caption</span>
                    <input
                      className="editor-input"
                      value={block.caption}
                      onChange={(event) =>
                        updateBlockAtIndex(safeContent, blockIndex, { ...block, caption: event.target.value }, onChange)
                      }
                      placeholder="Optional caption"
                    />
                  </label>
                  {uploadingBlockId === block.id ? (
                    <div className="field field--full">
                      <p className="block-editor__hint">Storing image in the local exam asset library...</p>
                    </div>
                  ) : null}
                  {block.url ? (
                    <div className="media-preview field--full">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={block.url} alt={block.alt || "Exam media"} />
                      {block.caption ? <p>{block.caption}</p> : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {block.type === "formula" ? (
                <div className="form-grid">
                  <label className="field field--full">
                    <span>LaTeX</span>
                    <textarea
                      className="editor-textarea"
                      rows={3}
                      value={block.latex}
                      onChange={(event) =>
                        updateBlockAtIndex(safeContent, blockIndex, { ...block, latex: event.target.value }, onChange)
                      }
                      placeholder={"\\frac{a}{b}"}
                    />
                  </label>
                  <label className="field">
                    <span>Display mode</span>
                    <select
                      className="editor-input"
                      value={block.displayMode ? "display" : "inline"}
                      onChange={(event) =>
                        updateBlockAtIndex(
                          safeContent,
                          blockIndex,
                          { ...block, displayMode: event.target.value === "display" },
                          onChange
                        )
                      }
                    >
                      <option value="display">Display</option>
                      <option value="inline">Inline</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Caption</span>
                    <input
                      className="editor-input"
                      value={block.caption}
                      onChange={(event) =>
                        updateBlockAtIndex(safeContent, blockIndex, { ...block, caption: event.target.value }, onChange)
                      }
                      placeholder="Optional caption"
                    />
                  </label>
                  <div className="formula-preview field--full">
                    <span className="eyebrow">Formula preview</span>
                    <code>{block.latex || "\\text{empty formula}"}</code>
                  </div>
                </div>
              ) : null}

              {block.type === "table" ? (
                <div className="form-grid">
                  <label className="field field--full">
                    <span>Table rows</span>
                    <textarea
                      className="editor-textarea"
                      rows={4}
                      value={serializeRows(block.rows)}
                      onChange={(event) =>
                        updateBlockAtIndex(safeContent, blockIndex, { ...block, rows: parseRows(event.target.value) }, onChange)
                      }
                      placeholder="Cell 1 | Cell 2"
                    />
                  </label>
                  <label className="field field--full">
                    <span>HTML override</span>
                    <textarea
                      className="editor-textarea"
                      rows={3}
                      value={block.html}
                      onChange={(event) =>
                        updateBlockAtIndex(safeContent, blockIndex, { ...block, html: event.target.value }, onChange)
                      }
                      placeholder="<table>...</table>"
                    />
                  </label>
                  <label className="field field--full">
                    <span>Caption</span>
                    <input
                      className="editor-input"
                      value={block.caption}
                      onChange={(event) =>
                        updateBlockAtIndex(safeContent, blockIndex, { ...block, caption: event.target.value }, onChange)
                      }
                      placeholder="Optional caption"
                    />
                  </label>
                  {block.rows.length > 0 ? (
                    <div className="table-preview field--full">
                      <table>
                        <tbody>
                          {block.rows.map((row, rowIndex) => (
                            <tr key={`${block.id}-${rowIndex}`}>
                              {row.map((cell, cellIndex) => (
                                <td key={`${block.id}-${rowIndex}-${cellIndex}`}>{cell}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {block.type === "list" ? (
                <div className="form-grid">
                  <label className="field field--full">
                    <span>Items</span>
                    <textarea
                      className="editor-textarea"
                      rows={4}
                      value={block.items.join("\n")}
                      onChange={(event) =>
                        updateBlockAtIndex(
                          safeContent,
                          blockIndex,
                          {
                            ...block,
                            items: event.target.value.split(/\r?\n/)
                          },
                          onChange
                        )
                      }
                      placeholder="One list item per line"
                    />
                  </label>
                  <label className="field">
                    <span>Order</span>
                    <select
                      className="editor-input"
                      value={block.ordered ? "ordered" : "unordered"}
                      onChange={(event) =>
                        updateBlockAtIndex(
                          safeContent,
                          blockIndex,
                          { ...block, ordered: event.target.value === "ordered" },
                          onChange
                        )
                      }
                    >
                      <option value="unordered">Bulleted</option>
                      <option value="ordered">Numbered</option>
                    </select>
                  </label>
                </div>
              ) : null}

              {block.type === "html" ? (
                <div className="form-grid">
                  <label className="field">
                    <span>Label</span>
                    <input
                      className="editor-input"
                      value={block.label}
                      onChange={(event) =>
                        updateBlockAtIndex(safeContent, blockIndex, { ...block, label: event.target.value }, onChange)
                      }
                    />
                  </label>
                  <label className="field field--full">
                    <span>HTML</span>
                    <textarea
                      className="editor-textarea"
                      rows={4}
                      value={block.html}
                      onChange={(event) =>
                        updateBlockAtIndex(safeContent, blockIndex, { ...block, html: event.target.value }, onChange)
                      }
                      placeholder="<div>Custom markup</div>"
                    />
                  </label>
                  {block.html ? (
                    <div className="html-preview field--full" dangerouslySetInnerHTML={{ __html: block.html }} />
                  ) : null}
                </div>
              ) : null}
                </div>
              ) : null}
            </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
