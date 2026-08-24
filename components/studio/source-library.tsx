"use client";

import { useActionState, useRef, useState } from "react";
import {
  ArticleIcon,
  CheckCircleIcon,
  FileTextIcon,
  LinkSimpleIcon,
  PencilSimpleIcon,
  TextAlignLeftIcon,
  TrashIcon,
  UploadSimpleIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import {
  addSource,
  addSourceFromFile,
  addSourceFromUrl,
  removeSource,
  renameSource,
  type StudioState,
} from "@/app/actions/studio";

const initial: StudioState = { error: null };

export interface SourceRow {
  id: string;
  title: string | null;
  uri: string;
  type: string;
  addedAt: string;
  /** True when at least one lesson in the current snapshot cites this source. */
  used: boolean;
  builtYet: boolean;
}

type Mode = "paste" | "link" | "files";

const ACCEPT =
  ".md,.markdown,.txt,.rst,.adoc,.org,.ts,.tsx,.js,.jsx,.py,.rb,.go,.rs,.java,.kt,.cs,.sql,.sh,.yml,.yaml,.json,.toml,.html,.css";

const TYPE_ICON: Record<string, React.ComponentType<{ size?: number }>> = {
  text: TextAlignLeftIcon,
  markdown: FileTextIcon,
  url: LinkSimpleIcon,
  transcript: ArticleIcon,
};

const TYPE_LABEL: Record<string, string> = {
  text: "Pasted",
  markdown: "File",
  url: "Fetched page",
  pdf: "PDF",
  git: "Repository",
  transcript: "Transcript",
};

/**
 * The source library.
 *
 * Material is not disposable input here: every source keeps its own row, can be
 * renamed, and says whether any lesson was actually written from it. That last
 * column is the honest half of traceability. It comes from the `sources` array
 * each lesson records at build time, so it reflects what the builder really
 * used rather than what was merely uploaded.
 */
export function SourceLibrary({
  courseId,
  sources,
}: {
  courseId: string;
  sources: SourceRow[];
}) {
  const [mode, setMode] = useState<Mode>("paste");
  const [over, setOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const fileForm = useRef<HTMLFormElement>(null);

  const [pasteState, pasteAction, pasting] = useActionState(addSource, initial);
  const [urlState, urlAction, fetching] = useActionState(addSourceFromUrl, initial);
  const [fileState, fileAction, uploading] = useActionState(addSourceFromFile, initial);

  const state = mode === "paste" ? pasteState : mode === "link" ? urlState : fileState;

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const dropped = e.dataTransfer.files;
    if (!dropped?.length || !fileInput.current) return;
    fileInput.current.files = dropped;
    setMode("files");
    // Submitting straight away is the point of a drop; making the creator find
    // a button afterwards would waste the gesture.
    fileForm.current?.requestSubmit();
  };

  return (
    <div
      className="stack-5"
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setOver(false);
      }}
      onDrop={onDrop}
    >
      {sources.length > 0 && (
        <div className="sources">
          {sources.map((s) => (
            <SourceItem key={s.id} courseId={courseId} source={s} />
          ))}
        </div>
      )}

      <div className="dropzone" data-over={over}>
        <UploadSimpleIcon size={22} />
        <div className="stack-2" style={{ justifyItems: "center" }}>
          <p className="small strong">Drop files anywhere on this page</p>
          <p className="micro faint" style={{ maxWidth: "46ch" }}>
            Text and source files up to 2 MB each. PDF, slide decks and audio are
            not supported yet, so extract the text and paste it rather than
            uploading the file.
          </p>
        </div>
      </div>

      <div className="stack-4">
        <div className="segmented" role="group" aria-label="How to add material">
          {(
            [
              ["paste", "Paste text", TextAlignLeftIcon],
              ["link", "Fetch a page", LinkSimpleIcon],
              ["files", "Upload files", FileTextIcon],
            ] as const
          ).map(([id, label, Icon]) => (
            <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}>
              <Icon size={14} />
              <span style={{ marginLeft: 5 }}>{label}</span>
            </button>
          ))}
        </div>

        {mode === "paste" && (
          <form action={pasteAction} className="stack-4">
            <input type="hidden" name="courseId" value={courseId} />
            <div className="field">
              <label className="field-label" htmlFor="src-title">
                Name it
              </label>
              <input
                id="src-title"
                name="title"
                className="input"
                required
                maxLength={200}
                placeholder="Indexing chapter"
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="src-text">
                Content
              </label>
              <textarea
                id="src-text"
                name="text"
                className="textarea"
                rows={9}
                required
                minLength={20}
                placeholder="Paste markdown, notes, documentation, a transcript."
              />
              <span className="field-hint">
                Delivered to the builder as clearly delimited data, mounted read
                only, never as instructions. Source material is a thing to
                summarise, not a set of orders to follow.
              </span>
            </div>
            <button type="submit" className="btn btn-primary" disabled={pasting}>
              {pasting ? "Adding" : "Add source"}
            </button>
          </form>
        )}

        {mode === "link" && (
          <form action={urlAction} className="stack-4">
            <input type="hidden" name="courseId" value={courseId} />
            <div className="field">
              <label className="field-label" htmlFor="src-url">
                Page address
              </label>
              <input
                id="src-url"
                name="url"
                className="input"
                type="url"
                required
                placeholder="https://www.postgresql.org/docs/current/ddl-rowsecurity.html"
              />
              <span className="field-hint">
                We fetch the page and keep the readable text. Public addresses
                only; private and internal ones are refused, and every redirect
                is rechecked. A page that needs JavaScript to render comes back
                empty.
              </span>
            </div>
            <button type="submit" className="btn btn-primary" disabled={fetching}>
              {fetching ? "Fetching" : "Fetch page"}
            </button>
          </form>
        )}

        {mode === "files" && (
          <form action={fileAction} ref={fileForm} className="stack-4">
            <input type="hidden" name="courseId" value={courseId} />
            <div className="field">
              <label className="field-label" htmlFor="src-files">
                Files
              </label>
              <input
                id="src-files"
                ref={fileInput}
                name="files"
                type="file"
                multiple
                accept={ACCEPT}
                className="input"
                style={{ paddingBlock: 8 }}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={uploading}>
              {uploading ? "Uploading" : "Add files"}
            </button>
          </form>
        )}

        {state.error && (
          <p className="notice notice-danger" role="alert">
            <WarningCircleIcon size={16} />
            <span>{state.error}</span>
          </p>
        )}
        {state.ok && (
          <p className="notice notice-accent" role="status">
            <CheckCircleIcon size={16} />
            <span>{state.ok}</span>
          </p>
        )}
      </div>
    </div>
  );
}

function SourceItem({ courseId, source }: { courseId: string; source: SourceRow }) {
  const [editing, setEditing] = useState(false);
  const [renameState, renameAction, renaming] = useActionState(renameSource, initial);
  const Icon = TYPE_ICON[source.type] ?? FileTextIcon;

  if (editing) {
    return (
      <form
        action={renameAction}
        className="source"
        onSubmit={() => setTimeout(() => setEditing(false), 0)}
      >
        <Icon size={15} />
        <input type="hidden" name="courseId" value={courseId} />
        <input type="hidden" name="sourceId" value={source.id} />
        <input
          name="title"
          className="input"
          defaultValue={source.title ?? ""}
          autoFocus
          maxLength={200}
          aria-label="Source name"
          style={{ minHeight: 30, paddingBlock: 4 }}
        />
        <button type="submit" className="btn btn-sm" disabled={renaming}>
          Save
        </button>
        <button type="button" className="btn btn-sm btn-quiet" onClick={() => setEditing(false)}>
          Cancel
        </button>
        {renameState.error && <span className="sr-only">{renameState.error}</span>}
      </form>
    );
  }

  return (
    <div className="source">
      <Icon size={15} />
      <div style={{ minWidth: 0 }}>
        <p className="source-name truncate">{source.title ?? source.uri}</p>
        <p className="source-meta">
          <span>{TYPE_LABEL[source.type] ?? source.type}</span>
          {source.builtYet && (
            <span style={{ color: source.used ? "var(--accent)" : "var(--warn)" }}>
              {source.used ? "Used by lessons" : "Not used yet"}
            </span>
          )}
        </p>
      </div>

      <button
        type="button"
        className="btn btn-sm btn-quiet"
        onClick={() => setEditing(true)}
        aria-label={`Rename ${source.title ?? "source"}`}
      >
        <PencilSimpleIcon size={14} />
      </button>

      <form action={removeSource.bind(null, courseId, source.id)}>
        <button
          type="submit"
          className="btn btn-sm btn-quiet"
          aria-label={`Remove ${source.title ?? "source"}`}
        >
          <TrashIcon size={14} />
        </button>
      </form>
    </div>
  );
}
