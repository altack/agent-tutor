"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import {
  HammerIcon,
  InfoIcon,
  TrashIcon,
  WarningCircleIcon,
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
    <form action={action} className="stack-4" id="build">
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="instructions" value={composed} />

      {revisions.length > 0 && (
        <div className="stack-3">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h3 className="title-s">
              {revisions.length} change{revisions.length === 1 ? "" : "s"} queued for the next
              version
            </h3>
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              onClick={() => {
                clearRevisions(courseId);
                setRevisions([]);
              }}
            >
              Clear all
            </button>
          </div>
          <div className="issues">
            {revisions.map((r) => (
              <div className="issue" key={r.id} data-severity="could">
                <InfoIcon size={15} />
                <span>
                  <span className="issue-title">{r.label}</span>
                  {r.scope && <span className="issue-why">{r.scope}</span>}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-quiet"
                  onClick={() => drop(r.id)}
                  aria-label={`Remove request: ${r.label}`}
                >
                  <TrashIcon size={13} />
                </button>
              </div>
            ))}
          </div>
          <p className="micro faint">
            These are held in this browser until you build. They become the
            builder&apos;s instructions for the next version.
          </p>
        </div>
      )}

      <div className="field">
        <label className="field-label" htmlFor="build-guidance">
          Anything else the builder should know
        </label>
        <textarea
          id="build-guidance"
          className="textarea"
          rows={3}
          value={guidance}
          maxLength={1200}
          placeholder="Assume the reader knows SQL. Keep it under twelve lessons. Put the practical exercise earlier."
          onChange={(e) => setGuidance(e.target.value)}
        />
        <span className="field-hint">
          Steers how the curriculum is shaped. It never becomes lesson content,
          which only ever comes from your sources.
        </span>
      </div>

      {(revisions.length > 0 || guidance) && (
        <div className="stack-2">
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            style={{ justifySelf: "start" }}
            aria-expanded={showText}
            onClick={() => setShowText((s) => !s)}
          >
            {showText ? "Hide" : "Show"} exactly what the builder receives
          </button>
          {showText && <pre className="buildlog">{composed}</pre>}
        </div>
      )}

      {state.error && (
        <p className="notice notice-danger" role="alert">
          <WarningCircleIcon size={16} />
          <span>{state.error}</span>
        </p>
      )}

      <div className="cluster">
        <button
          type="submit"
          className="btn btn-primary"
          disabled={pending || building || !hasSources}
        >
          <HammerIcon size={16} weight="bold" />
          {building
            ? "A build is already running"
            : pending
              ? "Queueing"
              : builtVersion
                ? "Build a new version"
                : "Build the course"}
        </button>

        {building && (
          <Link href={`/build/${courseId}`} className="btn">
            Watch it
          </Link>
        )}

        {!hasSources && (
          <span className="small faint">Add source material first.</span>
        )}
      </div>

      {builtVersion && !building && (
        <p className="notice">
          <InfoIcon size={16} />
          <span>
            v{builtVersion} stays exactly as it is. A new build publishes
            alongside it, and anyone partway through keeps the version they
            started on.
          </span>
        </p>
      )}
    </form>
  );
}
