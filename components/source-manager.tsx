"use client";

import { useActionState, useState } from "react";
import { addSource, removeSource, type StudioState } from "@/app/actions/studio";

const initial: StudioState = { error: null };

export interface SourceRow {
  id: string;
  title: string | null;
  uri: string;
  type: string;
}

export function SourceManager({
  courseId,
  sources,
}: {
  courseId: string;
  sources: SourceRow[];
}) {
  const [state, action, pending] = useActionState(addSource, initial);
  const [open, setOpen] = useState(sources.length === 0);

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
                <div className="xs faint mono">{s.type}</div>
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
        <form action={action} style={{ marginTop: 14 }}>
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
              The builder writes lessons only from what you paste here.
            </span>
          </div>
          {state.error && (
            <div className="notice bad small" style={{ marginBottom: 12 }} role="alert">
              {state.error}
            </div>
          )}
          {state.ok && (
            <div className="notice ok small" style={{ marginBottom: 12 }}>
              {state.ok}
            </div>
          )}
          <button type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add source"}
          </button>
        </form>
      )}
    </div>
  );
}
