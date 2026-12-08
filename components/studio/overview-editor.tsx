"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircleIcon,
  CircleNotchIcon,
  CloudSlashIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { saveCourseMeta } from "@/app/actions/studio";
import { CourseCardBody, cardClass } from "@/components/course/course-card";
import { LEVEL } from "@/components/ui/bits";

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

export interface OverviewEditorProps {
  courseId: string;
  name: string;
  description: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  tags: string[];
  lessons?: number;
  /** Server-rendered facts that sit under the live preview. */
  aside?: React.ReactNode;
}

const LEVELS = ["beginner", "intermediate", "advanced"] as const;

/**
 * Course metadata, autosaved.
 *
 * Everything here lives on the course row rather than in the snapshot, so it is
 * genuinely editable at any time and does not need a rebuild. The save state is
 * always on screen; there is no save button to forget.
 */
export function OverviewEditor(props: OverviewEditorProps) {
  const [form, setForm] = useState({
    name: props.name,
    description: props.description,
    difficulty: props.difficulty,
    tags: props.tags.join(", "),
  });
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(form);
  latest.current = form;

  const save = useCallback(async () => {
    setState("saving");
    setError(null);
    const fd = new FormData();
    fd.set("courseId", props.courseId);
    fd.set("name", latest.current.name);
    fd.set("description", latest.current.description);
    fd.set("difficulty", latest.current.difficulty);
    fd.set("tags", latest.current.tags);
    try {
      const result = await saveCourseMeta({ error: null }, fd);
      if (result.error) {
        setState("error");
        setError(result.error);
        return;
      }
      setState("saved");
    } catch {
      setState("error");
      setError("Could not reach the server. Your text is still here; try again.");
    }
  }, [props.courseId]);

  // Debounced autosave. The timer is cleared on unmount so a navigation part
  // way through typing does not fire a save against a stale form.
  const touch = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setState("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 900);
  };

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const tags = form.tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 10);
  const preview = { id: props.courseId, name: form.name.trim() || "Untitled course", tags };

  return (
    <div className="cs-split">
      <section className="cs-panel" aria-labelledby="ov-h">
        <div className="cs-panel-head">
          <h3 id="ov-h">Course details</h3>
          <SaveState state={state} onRetry={() => void save()} />
        </div>
        <p className="cs-panel-note">
          Stored on the course itself, so any of it can change at any time without a rebuild.
        </p>

        <div className="cs-form">
          <div className="ui-field">
            <label className="ui-label" htmlFor="ov-name">
              Course name
            </label>
            <input
              id="ov-name"
              className="ui-input"
              value={form.name}
              maxLength={120}
              onChange={(e) => touch({ name: e.target.value })}
            />
          </div>

          <div className="ui-field">
            <label className="ui-label" htmlFor="ov-desc">
              Description
            </label>
            <textarea
              id="ov-desc"
              className="ui-textarea"
              rows={4}
              value={form.description}
              maxLength={600}
              onChange={(e) => touch({ description: e.target.value })}
              aria-describedby="ov-desc-hint"
            />
            <span className="ui-hint" id="ov-desc-hint" data-warn={form.description.length < 40 || undefined}>
              {form.description.length < 40
                ? "Under 40 characters reads as unfinished on the course page."
                : `${600 - form.description.length} characters left.`}
            </span>
          </div>

          <div className="ui-field">
            <span className="ui-label" id="ov-level">
              Level
            </span>
            <div className="ui-segmented cs-levels" role="group" aria-labelledby="ov-level">
              {LEVELS.map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={form.difficulty === l}
                  onClick={() => form.difficulty !== l && touch({ difficulty: l })}
                >
                  {l.charAt(0).toUpperCase() + l.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="ui-field">
            <label className="ui-label" htmlFor="ov-tags">
              Tags
            </label>
            <input
              id="ov-tags"
              className="ui-input"
              value={form.tags}
              maxLength={300}
              placeholder="postgres, security, backend"
              onChange={(e) => touch({ tags: e.target.value })}
              aria-describedby="ov-tags-hint"
            />
            {tags.length > 0 ? (
              <span className="cs-tags" aria-hidden="true">
                {tags.map((t) => (
                  <span key={t} className="ui-tag">
                    {t}
                  </span>
                ))}
              </span>
            ) : null}
            <span className="ui-hint" id="ov-tags-hint">
              Comma separated, up to ten. They group the course in Explore and pick its colours.
            </span>
          </div>

          {error && (
            <p className="cs-error" role="alert">
              <WarningCircleIcon size={16} />
              <span>{error}</span>
            </p>
          )}
        </div>
      </section>

      <aside className="cs-aside">
        <div className="cs-preview">
          <p className="cs-preview-label">In Explore</p>
          <div className={cardClass(preview, "cs-preview-card")}>
            <CourseCardBody
              course={preview}
              desc={form.description}
              foot={
                <>
                  <span>{LEVEL[form.difficulty]}</span>
                  {props.lessons ? <span>{props.lessons} lessons</span> : null}
                </>
              }
            />
          </div>
        </div>
        {props.aside}
      </aside>
    </div>
  );
}

function SaveState({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === "error") {
    return (
      <button type="button" className="cs-savestate" data-state="error" onClick={onRetry}>
        <CloudSlashIcon size={14} />
        Not saved. Retry
      </button>
    );
  }
  const label =
    state === "saving"
      ? "Saving"
      : state === "saved"
        ? "Saved"
        : state === "dirty"
          ? "Unsaved changes"
          : "Up to date";
  return (
    <span className="cs-savestate" data-state={state} aria-live="polite">
      {state === "saving" ? (
        <CircleNotchIcon size={14} className="cs-spin" />
      ) : (
        <CheckCircleIcon size={14} weight={state === "saved" ? "fill" : "regular"} />
      )}
      {label}
    </span>
  );
}
