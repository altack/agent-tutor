"use client";

import { useActionState, useState } from "react";
import {
  addSource,
  addSourceFromFile,
  addSourceFromUrl,
  removeSource,
  type StudioState,
} from "@/app/actions/studio";

const initial: StudioState = { error: null };

export interface SourceRow {
  id: string;
  title: string | null;
  uri: string;
  type: string;
}

type Mode = "paste" | "url" | "file";

const TYPE_LABEL: Record<string, string> = {
  text: "pasted",
  markdown: "file",
  url: "fetched",
  pdf: "pdf",
  git: "repo",
};

export function SourceManager({
  courseId,
  sources,
}: {
  courseId: string;
  sources: SourceRow[];
}) {
  const [mode, setMode] = useState<Mode>("paste");
  const [open, setOpen] = useState(sources.length === 0);

  const [pasteState, pasteAction, pasting] = useActionState(addSource, initial);
  const [urlState, urlAction, fetching] = useActionState(addSourceFromUrl, initial);
  const [fileState, fileAction, uploading] = useActionState(addSourceFromFile, initial);

  const state =
    mode === "paste" ? pasteState : mode === "url" ? urlState : fileState;

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h3 style={{ margin: 0 }}>Sources ({sources.length})</h3>
        <button className="btn-sm btn-ghost" onClick={() => setOpen((o) => !o)}>
          {open ? "Close" : "Add source"}
        </button>
      </div>

      <p className="xs faint" style={{ marginTop: 0 }}>
        Delivered to the builder as clearly-delimited data, mounted read-only,
        never as instructions. Source material is a thing to summarise, not a
        set of orders to follow.
      </p>

      {sources.length > 0 && (
        <div className="stack" style={{ gap: 8, margin: "14px 0" }}>
          {sources.map((s) => (
            <div
              key={s.id}
              className="row"
              style={{
                justifyContent: "space-between",
                padding: "9px 12px",
                border: "1px solid var(--line-soft)",
                borderRadius: "var(--r-sm)",
                background: "var(--surface-2)",
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div className="small" style={{ fontWeight: 540 }}>
                  {s.title ?? s.uri}
                </div>
                <div className="xs faint">{TYPE_LABEL[s.type] ?? s.type}</div>
              </div>
              <form action={removeSource.bind(null, courseId, s.id)}>
                <button className="btn-sm btn-ghost" type="submit">
                  Remove
                </button>
              </form>
            </div>
          ))}
        </div>
      )}

      {open && (
        <>
          <div className="row" style={{ gap: 4, margin: "16px 0 14px" }}>
            {(["paste", "url", "file"] as const).map((m) => (
              <button
                key={m}
                className={mode === m ? "btn-sm" : "btn-sm btn-ghost"}
                onClick={() => setMode(m)}
                aria-pressed={mode === m}
              >
                {m === "paste" ? "Paste text" : m === "url" ? "From URL" : "Upload files"}
              </button>
            ))}
          </div>

          {mode === "paste" && (
            <form action={pasteAction}>
              <input type="hidden" name="courseId" value={courseId} />
              <div className="field">
                <span className="label">Title</span>
                <input name="title" placeholder="Indexing chapter" required />
              </div>
              <div className="field">
                <span className="label">Content</span>
                <textarea
                  name="text"
                  rows={9}
                  placeholder="Paste markdown, notes, docs, a transcript…"
                  required
                />
                <span className="hint">
                  The builder writes lessons only from what you give it.
                </span>
              </div>
              <button type="submit" disabled={pasting}>
                {pasting ? "Adding…" : "Add source"}
              </button>
            </form>
          )}

          {mode === "url" && (
            <form action={urlAction}>
              <input type="hidden" name="courseId" value={courseId} />
              <div className="field">
                <span className="label">Page URL</span>
                <input
                  name="url"
                  type="url"
                  placeholder="https://www.postgresql.org/docs/current/ddl-rowsecurity.html"
                  required
                />
                <span className="hint">
                  We fetch the page and keep the readable text. Public addresses
                  only — private and internal ones are refused. Pages that need
                  JavaScript to render will come back empty.
                </span>
              </div>
              <button type="submit" disabled={fetching}>
                {fetching ? "Fetching…" : "Fetch page"}
              </button>
            </form>
          )}

          {mode === "file" && (
            <form action={fileAction}>
              <input type="hidden" name="courseId" value={courseId} />
              <div className="field">
                <span className="label">Files</span>
                <input
                  name="files"
                  type="file"
                  multiple
                  accept=".md,.markdown,.txt,.rst,.adoc,.org,.ts,.tsx,.js,.jsx,.py,.rb,.go,.rs,.java,.kt,.cs,.sql,.sh,.yml,.yaml,.json,.toml,.html,.css"
                />
                <span className="hint">
                  Text and source files, up to 2 MB each. PDF is not supported
                  yet — paste the text instead.
                </span>
              </div>
              <button type="submit" disabled={uploading}>
                {uploading ? "Uploading…" : "Add files"}
              </button>
            </form>
          )}

          {state.error && (
            <div className="notice bad small" style={{ marginTop: 14 }} role="alert">
              {state.error}
            </div>
          )}
          {state.ok && (
            <div className="notice ok small" style={{ marginTop: 14 }}>
              {state.ok}
            </div>
          )}
        </>
      )}
    </div>
  );
}
