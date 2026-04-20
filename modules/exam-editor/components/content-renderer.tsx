import { type ReactNode } from "react";
import katex from "katex";

import { type ContentBlock, type FormulaBlock, type RichContent, type TextBlock } from "../lib/exam-format";

type ContentRendererProps = {
  content: RichContent;
  compact?: boolean;
};

type InlineFlowBlock = TextBlock | FormulaBlock;

function renderFormula(block: FormulaBlock): string | null {
  try {
    return katex.renderToString(block.latex || "\\text{ }", {
      throwOnError: false,
      displayMode: block.displayMode
    });
  } catch {
    return null;
  }
}

function edgeText(block: InlineFlowBlock, side: "start" | "end"): string {
  if (block.type === "text") {
    return side === "start" ? block.text.charAt(0) : block.text.slice(-1);
  }

  return "";
}

function needsInlineSpace(previous: InlineFlowBlock, next: InlineFlowBlock): boolean {
  const previousTail = edgeText(previous, "end");
  const nextHead = edgeText(next, "start");

  if (!nextHead && !previousTail) {
    return true;
  }

  if (nextHead && /^[.,;:!?%)\]}]/.test(nextHead)) {
    return false;
  }

  if (previousTail && /[(\[{/\\-]$/.test(previousTail)) {
    return false;
  }

  return true;
}

function renderInlineBlock(block: InlineFlowBlock): ReactNode {
  if (block.type === "text") {
    return (
      <span key={block.id} className="content-renderer__flow-text">
        {block.text}
      </span>
    );
  }

  const renderedFormula = renderFormula(block);

  return renderedFormula ? (
    <span
      key={block.id}
      className="content-renderer__formula-inline"
      dangerouslySetInnerHTML={{ __html: renderedFormula }}
    />
  ) : (
    <code key={block.id} className="content-renderer__formula-inline-code">
      {block.latex}
    </code>
  );
}

export function ContentRenderer({ content, compact = false }: ContentRendererProps) {
  const nodes: ReactNode[] = [];
  let inlineFlow: InlineFlowBlock[] = [];

  function flushInlineFlow() {
    if (inlineFlow.length === 0) {
      return;
    }

    const parts: ReactNode[] = [];

    inlineFlow.forEach((block, index) => {
      if (index > 0 && needsInlineSpace(inlineFlow[index - 1], block)) {
        parts.push(" ");
      }
      parts.push(renderInlineBlock(block));
    });

    nodes.push(
      <p key={`flow-${inlineFlow[0].id}`} className="content-renderer__flow">
        {parts}
      </p>
    );

    inlineFlow = [];
  }

  for (const block of content.blocks) {
    if (block.type === "text" || (block.type === "formula" && !block.displayMode && !block.caption)) {
      inlineFlow.push(block);
      continue;
    }

    flushInlineFlow();

    switch (block.type) {
      case "image":
        nodes.push(
          <figure key={block.id} className="content-renderer__image">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={block.url} alt={block.alt || "Exam illustration"} />
            {block.caption ? <figcaption>{block.caption}</figcaption> : null}
          </figure>
        );
        break;
      case "formula":
        const renderedFormula = renderFormula(block);

        nodes.push(
          <figure key={block.id} className="content-renderer__formula">
            {renderedFormula ? (
              <div
                className={`content-renderer__formula-math ${
                  block.displayMode ? "content-renderer__formula-math--display" : "content-renderer__formula-math--inline"
                }`}
                dangerouslySetInnerHTML={{ __html: renderedFormula }}
              />
            ) : (
              <pre>{block.latex}</pre>
            )}
            {block.caption ? <figcaption>{block.caption}</figcaption> : null}
          </figure>
        );
        break;
      case "table":
        nodes.push(
          <figure key={block.id} className="content-renderer__table">
            {block.rows.length > 0 ? (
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
            ) : block.html ? (
              <div dangerouslySetInnerHTML={{ __html: block.html }} />
            ) : null}
            {block.caption ? <figcaption>{block.caption}</figcaption> : null}
          </figure>
        );
        break;
      case "list":
        nodes.push(
          block.ordered ? (
            <ol key={block.id} className="content-renderer__list">
              {block.items.map((item, index) => (
                <li key={`${block.id}-${index}`}>{item}</li>
              ))}
            </ol>
          ) : (
            <ul key={block.id} className="content-renderer__list">
              {block.items.map((item, index) => (
                <li key={`${block.id}-${index}`}>{item}</li>
              ))}
            </ul>
          )
        );
        break;
      case "html":
        nodes.push(
          <div key={block.id} className="content-renderer__html" dangerouslySetInnerHTML={{ __html: block.html }} />
        );
        break;
      default:
        break;
    }
  }

  flushInlineFlow();

  return (
    <div className={`content-renderer ${compact ? "content-renderer--compact" : ""}`}>
      {nodes}
    </div>
  );
}
