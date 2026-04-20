import Link from "next/link";
import type { ReactNode } from "react";

import { getToolBySlug, toolRegistry } from "@/lib/tools/registry";

type StudioShellProps = {
  title: string;
  description: string;
  children: ReactNode;
  currentTool?: string;
  immersive?: boolean;
};

export function StudioShell({ title, description, children, currentTool, immersive = false }: StudioShellProps) {
  const activeTool = currentTool ? getToolBySlug(currentTool) : null;

  return (
    <div className={`studio-shell ${immersive ? "studio-shell--immersive" : ""}`}>
      <aside className="activity-bar studio-shell__rail" aria-label="Tool navigation">
        <Link href="/" className="activity-bar__brand studio-shell__brand-badge" aria-label="Open dashboard">
          HS
        </Link>

        <nav className="activity-bar__nav studio-shell__rail-nav" aria-label="Registered tools">
          <Link
            href="/"
            title="Dashboard"
            className={`activity-bar__button studio-shell__rail-link ${currentTool ? "" : "activity-bar__button--active"}`}
          >
            DB
          </Link>
          {toolRegistry.map((tool) => (
            <Link
              key={tool.slug}
              href={tool.href}
              title={tool.title}
              className={`activity-bar__button studio-shell__rail-link ${currentTool === tool.slug ? "activity-bar__button--active" : ""}`}
            >
              {tool.shortLabel}
            </Link>
          ))}
        </nav>

        <div className="activity-bar__footer studio-shell__rail-footer">{toolRegistry.length}</div>
      </aside>

      <div className="studio-shell__frame">
        <header className="studio-shell__titlebar">
          <div className="studio-shell__titlegroup">
            <p className="studio-shell__path">
              HIGH SCHOOL STUDIO / {activeTool ? activeTool.slug.toUpperCase() : "DASHBOARD"}
            </p>
            <div className="studio-shell__headline">
              <strong>{title}</strong>
              <span>{description}</span>
            </div>
          </div>

          <div className="studio-shell__meta">
            <span className="summary-chip">{activeTool ? "tool" : "workspace"}</span>
            {activeTool ? <span className="summary-chip summary-chip--accent">{activeTool.shortLabel}</span> : null}
            <span className="summary-chip">{toolRegistry.length} tools</span>
          </div>
        </header>

        <main className={`studio-shell__main ${immersive ? "studio-shell__main--immersive" : ""}`}>{children}</main>
      </div>
    </div>
  );
}
