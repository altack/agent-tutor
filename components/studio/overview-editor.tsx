"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircleIcon,
  CircleNotchIcon,
  CloudSlashIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { saveCourseMeta } from "@/app/actions/studio";

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

export interface OverviewEditorProps {
  courseId: string;
  name: string;
  description: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  tags: string[];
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

  return (
    <div className="stack-5">
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <SaveState state={state} onRetry={() => void save()} />
      </div>

      <div className="field">
        <label className="field-label" htmlFor="ov-name">
          Course name
        </label>
        <input
          id="ov-name"
          className="input"
          value={form.name}
          maxLength={120}
          onChange={(e) => touch({ name: e.target.value })}
        />
      </div>

      <div className="field">
        <label className="field-label" htmlFor="ov-desc">
          Description
        </label>
        <textarea
          id="ov-desc"
          className="textarea"
          rows={3}
          value={form.description}
          maxLength={600}
          onChange={(e) => touch({ description: e.target.value })}
        />
        <span className="field-hint">
          {form.description.length < 40
            ? "Under 40 characters reads as unfinished on the course page."
            : `${600 - form.description.length} characters left.`}
        </span>
      </div>

      <div className="field">
        <label className="field-label" htmlFor="ov-level">
          Level
        </label>
        <select
          id="ov-level"
          className="select"
          value={form.difficulty}
          onChange={(e) =>
            touch({ difficulty: e.target.value as OverviewEditorProps["difficulty"] })
          }
        >
          {LEVELS.map((l) => (
            <option key={l} value={l}>
              {l.charAt(0).toUpperCase() + l.slice(1)}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label className="field-label" htmlFor="ov-tags">
          Tags
        </label>
        <input
          id="ov-tags"
          className="input"
          value={form.tags}
          maxLength={300}
          placeholder="postgres, security, backend"
          onChange={(e) => touch({ tags: e.target.value })}
        />
        <span className="field-hint">
          Comma separated, up to ten. These drive the subject grouping and the
          cover artwork.
        </span>
      </div>

      {error && (
        <p className="notice notice-danger" role="alert">
          <WarningCircleIcon size={16} />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

function SaveState({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === "error") {
    return (
      <button type="button" className="savestate" data-state="error" onClick={onRetry}>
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
    <span className="savestate" data-state={state} aria-live="polite">
      {state === "saving" ? (
        <CircleNotchIcon size={14} />
      ) : (
        <CheckCircleIcon size={14} weight={state === "saved" ? "fill" : "regular"} />
      )}
      {label}
    </span>
  );
}
