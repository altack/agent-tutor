"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import {
  CircleNotchIcon,
  HammerIcon,
  InfoIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import { requestBuild, type StudioState } from "@/app/actions/studio";
import {
  clearRevisions,
  foldIntoInstructions,
  readRevisions,
  writeRevisions,
  type Revision,
} from "@/lib/studio/revisions";

const initial: StudioState = { error: null };

export interface BuildPanelProps {
  courseId: string;
  hasSources: boolean;
  building: boolean;
  builtVersion: string | null;
}

/**
 * Requesting a build.
 *
 * Any revision requests collected in the curriculum are shown here before they
 * are sent, and the exact text the builder will receive is visible on demand.
 * Nothing is applied silently; a build is the only thing that changes lesson
 * content, and it produces a new version rather than overwriting the old one.
 */
export function BuildPanel({ courseId, hasSources, building, builtVersion }: BuildPanelProps) {
  const [state, action, pending] = useActionState(requestBuild, initial);
  const [guidance, setGuidance] = useState("");
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [showText, setShowText] = useState(false);

  useEffect(() => setRevisions(readRevisions(courseId)), [courseId]);

  const drop = (id: string) => {
    const next = revisions.filter((r) => r.id !== id);
    setRevisions(next);
    writeRevisions(courseId, next);
  };

  const composed = foldIntoInstructions(guidance, revisions);

  return (
    <form action={action} className="cs-panel cs-build" id="build">
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="instructions" value={composed} />

      <div className="cs-panel-head">
        <h3>{builtVersion ? "Build a new version" : "Build the course"}</h3>
        {builtVersion ? <span className="cs-mono">now v{builtVersion}</span> : null}
      </div>

      {revisions.length > 0 && (
        <div className="cs-queue">
          <div className="cs-queue-head">
            <b>
              {revisions.length} change{revisions.length === 1 ? "" : "s"} queued
            </b>
            <button
              type="button"
              className="ui-btn ghost sm"
              onClick={() => {
                clearRevisions(courseId);
                setRevisions([]);
              }}
            >
              Clear
            </button>
          </div>
          <ul>
            {revisions.map((r) => (
              <li key={r.id}>
                <span>
                  <b>{r.label}</b>
                  {r.scope && <small>{r.scope}</small>}
                </span>
                <button
                  type="button"
                  className="ui-icon-btn plain sm"
                  onClick={() => drop(r.id)}
                  aria-label={`Remove request: ${r.label}`}
                >
                  <XIcon size={13} />
                </button>
              </li>
            ))}
          </ul>
          <p className="ui-hint">Held in this browser until you build.</p>
        </div>
      )}

      <div className="ui-field">
        <label className="ui-label" htmlFor="build-guidance">
          Notes for the builder
        </label>
        <textarea
          id="build-guidance"
          className="ui-textarea"
          rows={3}
          value={guidance}
          maxLength={1200}
          placeholder="Assume the reader knows SQL. Keep it under twelve lessons."
          onChange={(e) => setGuidance(e.target.value)}
          aria-describedby="build-guidance-hint"
        />
        <span className="ui-hint" id="build-guidance-hint">
          Shapes the curriculum. Never becomes content: that only comes from your sources.
        </span>
      </div>

      {(revisions.length > 0 || guidance) && (
        <div className="cs-reveal">
          <button
            type="button"
            className="cs-link-btn"
            aria-expanded={showText}
            onClick={() => setShowText((s) => !s)}
          >
            {showText ? "Hide" : "Show"} exactly what the builder receives
          </button>
          {showText && <pre className="cs-pre">{composed}</pre>}
        </div>
      )}

      {state.error && (
        <p className="cs-error" role="alert">
          <WarningCircleIcon size={16} />
          <span>{state.error}</span>
        </p>
      )}

      {building ? (
        <Link href={`/build/${courseId}`} className="ui-btn primary block">
          <CircleNotchIcon size={16} className="cs-spin" /> Building now · watch it
        </Link>
      ) : (
        <button type="submit" className="ui-btn primary block" disabled={pending || !hasSources}>
          <HammerIcon size={16} weight="bold" />
          {pending ? "Queueing" : builtVersion ? "Build a new version" : "Build the course"}
        </button>
      )}

      <p className="ui-hint cs-build-note">
        {!hasSources ? (
          "Add source material first."
        ) : builtVersion ? (
          <>
            <InfoIcon size={13} /> v{builtVersion} stays as it is. Learners partway through keep the version they
            started.
          </>
        ) : (
          "Takes a few minutes. You can leave this page."
        )}
      </p>
    </form>
  );
}
