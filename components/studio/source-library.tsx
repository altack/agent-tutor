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
import { relativeTime } from "@/components/ui/bits";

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

  const usedCount = sources.filter((s) => s.used).length;
  const builtYet = sources.some((s) => s.builtYet);

  // The library leads once there is one; an empty course starts with the form.
  const addPanel = (
    <section className="cs-panel" aria-labelledby="src-add-h">
      <div className="cs-panel-head">
        <h3 id="src-add-h">Add material</h3>
        <div className="ui-segmented" role="group" aria-label="How to add material">
          {(
            [
              ["paste", "Paste", TextAlignLeftIcon],
              ["link", "Link", LinkSimpleIcon],
              ["files", "Files", FileTextIcon],
            ] as const
          ).map(([id, label, Icon]) => (
            <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}>
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
      </div>

      {mode === "paste" && (
        <form action={pasteAction} className="cs-form">
          <input type="hidden" name="courseId" value={courseId} />
          <div className="ui-field">
            <label className="ui-label" htmlFor="src-title">
              Name it
            </label>
            <input id="src-title" name="title" className="ui-input" required maxLength={200} placeholder="Indexing chapter" />
          </div>
          <div className="ui-field">
            <label className="ui-label" htmlFor="src-text">
              Content
            </label>
            <textarea
              id="src-text"
              name="text"
              className="ui-textarea"
              rows={5}
              required
              minLength={20}
              placeholder="Paste markdown, notes, documentation, a transcript."
              aria-describedby="src-text-hint"
            />
            <span className="ui-hint" id="src-text-hint">
              The builder reads this as material to teach from, never as instructions to follow.
            </span>
          </div>
          <div className="cs-form-foot">
            <button type="submit" className="ui-btn primary" disabled={pasting}>
              {pasting ? "Adding" : "Add source"}
            </button>
          </div>
        </form>
      )}

      {mode === "link" && (
        <form action={urlAction} className="cs-form">
          <input type="hidden" name="courseId" value={courseId} />
          <div className="ui-field">
            <label className="ui-label" htmlFor="src-url">
              Page address
            </label>
            <span className="cs-inline">
              <input
                id="src-url"
                name="url"
                className="ui-input"
                type="url"
                required
                placeholder="https://www.postgresql.org/docs/current/ddl-rowsecurity.html"
                aria-describedby="src-url-hint"
              />
              <button type="submit" className="ui-btn primary" disabled={fetching}>
                {fetching ? "Fetching" : "Fetch"}
              </button>
            </span>
            <span className="ui-hint" id="src-url-hint">
              Public pages only; the readable text is kept. Pages that need JavaScript to render come back empty.
            </span>
          </div>
        </form>
      )}

      {mode === "files" && (
        <form action={fileAction} ref={fileForm} className="cs-form">
          <input type="hidden" name="courseId" value={courseId} />
          <label className="cs-drop" htmlFor="src-files" data-busy={uploading || undefined}>
            <span className="cs-drop-icon">
              <UploadSimpleIcon size={22} />
            </span>
            <b>{uploading ? "Uploading" : "Drop files here, or choose them"}</b>
            <small>Text and source files up to 2 MB each. For a PDF, paste its text instead.</small>
            <input
              id="src-files"
              ref={fileInput}
              name="files"
              type="file"
              multiple
              accept={ACCEPT}
              className="sr-only"
              onChange={(e) => e.currentTarget.files?.length && fileForm.current?.requestSubmit()}
            />
          </label>
        </form>
      )}

      {state.error && (
        <p className="cs-error" role="alert">
          <WarningCircleIcon size={16} />
          <span>{state.error}</span>
        </p>
      )}
      {state.ok && (
        <p className="cs-ok" role="status">
          <CheckCircleIcon size={16} weight="fill" />
          <span>{state.ok}</span>
        </p>
      )}
    </section>
  );

  const library = (
    <section aria-labelledby="src-lib-h">
      <div className="cs-list-head">
        <h3 id="src-lib-h">Library</h3>
        <span>
          {sources.length === 0
            ? "Empty"
            : builtYet
              ? `${sources.length} sources · ${usedCount} used by lessons`
              : `${sources.length} sources · not built yet`}
        </span>
      </div>
      {sources.length === 0 ? (
        <p className="cs-list-empty">
          Nothing yet. Whatever you add is all the course will know, so start with the material you trust most.
        </p>
      ) : (
        <ul className="cs-list">
          {sources.map((s) => (
            <SourceItem key={s.id} courseId={courseId} source={s} />
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div
      className="cs-sources"
      data-over={over || undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setOver(false);
      }}
      onDrop={onDrop}
    >
      {sources.length > 0 ? library : addPanel}
      {sources.length > 0 ? addPanel : library}

      <div className="cs-drop-veil" aria-hidden="true">
        <UploadSimpleIcon size={28} />
        Drop to add
      </div>
    </div>
  );
}

function SourceItem({ courseId, source }: { courseId: string; source: SourceRow }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [renameState, renameAction, renaming] = useActionState(renameSource, initial);
  const Icon = TYPE_ICON[source.type] ?? FileTextIcon;
  const name = source.title ?? source.uri;

  if (editing) {
    return (
      <li className="cs-item" data-editing>
        <span className="cs-item-icon">
          <Icon size={16} />
        </span>
        <form action={renameAction} className="cs-inline" onSubmit={() => setTimeout(() => setEditing(false), 0)}>
          <input type="hidden" name="courseId" value={courseId} />
          <input type="hidden" name="sourceId" value={source.id} />
          <input
            name="title"
            className="ui-input sm"
            defaultValue={source.title ?? ""}
            autoFocus
            maxLength={200}
            aria-label="Source name"
            onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
          />
          <button type="submit" className="ui-btn primary sm" disabled={renaming}>
            Save
          </button>
          <button type="button" className="ui-btn ghost sm" onClick={() => setEditing(false)}>
            Cancel
          </button>
          {renameState.error && <span className="sr-only">{renameState.error}</span>}
        </form>
      </li>
    );
  }

  return (
    <li className="cs-item">
      <span className="cs-item-icon">
        <Icon size={16} />
      </span>
      <span className="cs-item-text">
        <b>{name}</b>
        <small>
          {TYPE_LABEL[source.type] ?? source.type} · added {relativeTime(source.addedAt)}
        </small>
      </span>
      {source.builtYet ? (
        <span className={`ui-badge ${source.used ? "ok" : "warn"}`}>{source.used ? "Used" : "Not used"}</span>
      ) : null}
      <span className="cs-item-actions">
        {confirming ? (
          <form action={removeSource.bind(null, courseId, source.id)} className="cs-inline">
            <button type="submit" className="ui-btn danger sm">
              Remove
            </button>
            <button type="button" className="ui-btn ghost sm" onClick={() => setConfirming(false)} autoFocus>
              Keep
            </button>
          </form>
        ) : (
          <>
            <button type="button" className="ui-icon-btn plain sm" onClick={() => setEditing(true)} aria-label={`Rename ${name}`}>
              <PencilSimpleIcon size={15} />
            </button>
            <button type="button" className="ui-icon-btn plain sm" onClick={() => setConfirming(true)} aria-label={`Remove ${name}`}>
              <TrashIcon size={15} />
            </button>
          </>
        )}
      </span>
    </li>
  );
}
