import Link from "next/link";

import { StudioShell } from "@/components/studio-shell";
import { toolRegistry } from "@/lib/tools/registry";

export default function HomePage() {
  const readyTools = toolRegistry.filter((tool) => tool.status === "ready").length;

  return (
    <StudioShell
      title="Dashboard"
      description="Registry, quick launch, and workspace context for every tool inside the studio."
    >
      <div className="dashboard-workbench">
        <aside className="sidebar dashboard-workbench__sidebar">
          <div className="brand-block">
            <p className="brand-mark">Studio Workspace</p>
            <p className="brand-subtitle">NEXT.JS MULTI-TOOL WORKBENCH</p>
            <div className="brand-meta">
              <span>{toolRegistry.length} registered</span>
              <span>{readyTools} ready</span>
              <span>shared shell</span>
            </div>
          </div>

          <section className="sidebar-section">
            <p className="sidebar-section__title">Tool Explorer</p>
            {toolRegistry.map((tool) => (
              <Link key={tool.slug} href={tool.href} className="nav-pill">
                <strong>
                  {tool.shortLabel} / {tool.title}
                </strong>
                <span>{tool.summary}</span>
              </Link>
            ))}
          </section>

          <section className="sidebar-section">
            <p className="sidebar-section__title">Workspace Nodes</p>
            <div className="sidebar-file-card">
              <strong>modules/</strong>
              <span>Tool implementation lives here. Each tool exports metadata and UI from one module boundary.</span>
            </div>
            <div className="sidebar-file-card">
              <strong>app/api/tools/</strong>
              <span>Tool routes stay namespaced so future tools can add APIs without collisions.</span>
            </div>
            <div className="sidebar-file-card">
              <strong>storage/</strong>
              <span>Local exams, assets, and raw imports stay outside the tool code and inside one shared runtime area.</span>
            </div>
          </section>
        </aside>

        <main className="workspace">
          <header className="topbar">
            <div className="search-shell">
              <span className="search-shell__hint">Command</span>
              <span className="search-shell__command">Open a tool, inspect the registry, or expand the workspace.</span>
            </div>

            <nav className="top-nav" aria-label="Dashboard sections">
              <span className="top-nav__item top-nav__item--active">Overview</span>
              <span className="top-nav__item">Registry</span>
              <span className="top-nav__item">Storage</span>
            </nav>

            <div className="top-actions">
              <Link href="/tools/exam-editor" className="primary-button primary-button--dark">
                Open Exam Editor
              </Link>
            </div>
          </header>

          <section className="status-banner status-banner--neutral">
            <span className="status-banner__message">
              Studio ready. Add more tools under <code>modules/</code> and register them once in <code>lib/tools/registry.ts</code>.
            </span>
            <small className="status-banner__meta">shared shell active</small>
          </section>

          <section className="canvas">
            <div className="hero-card">
              <div className="hero-card__icon">HS</div>
              <h1>Shared Tool Workspace</h1>
              <p>
                The dashboard now behaves like a control room instead of a landing page. Every tool can plug into the same
                shell, inherit the same navigation language, and keep its own focused workspace inside that frame.
              </p>

              <div className="hero-card__actions">
                <Link href="/tools/exam-editor" className="action-card">
                  <strong>Launch the exam editor</strong>
                  <span>Jump directly into the first registered tool and continue working inside the shared shell.</span>
                </Link>
                <div className="action-card action-card--static">
                  <strong>Register the next tool</strong>
                  <span>Add a module under <code>modules/</code>, then expose it through the registry and route tree.</span>
                </div>
              </div>

              <div className="stats-strip">
                <div>
                  <strong>{toolRegistry.length}</strong>
                  <span>Registered tools</span>
                </div>
                <div>
                  <strong>{readyTools}</strong>
                  <span>Ready now</span>
                </div>
                <div>
                  <strong>1</strong>
                  <span>Shared shell</span>
                </div>
                <div>
                  <strong>/tools/*</strong>
                  <span>Route pattern</span>
                </div>
              </div>
            </div>

            <section className="library-panel">
              <div className="section-heading section-heading--wrap">
                <div>
                  <p className="eyebrow">Registry</p>
                  <h2>Available tools</h2>
                </div>
              </div>

              <div className="exam-table">
                <div className="exam-table__header">
                  <span>Tool</span>
                  <span>Status</span>
                  <span>Route</span>
                  <span>Module</span>
                  <span>Summary</span>
                  <span />
                </div>

                {toolRegistry.map((tool) => (
                  <div key={tool.slug} className="exam-table__row">
                    <div>
                      <strong>{tool.title}</strong>
                      <small>{tool.shortLabel}</small>
                    </div>
                    <span>{tool.status}</span>
                    <span>{tool.href}</span>
                    <span>{`modules/${tool.slug}`}</span>
                    <span>{tool.summary}</span>
                    <div className="exam-table__actions">
                      <Link href={tool.href} className="inline-chip">
                        Open
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </section>
        </main>
      </div>
    </StudioShell>
  );
}
