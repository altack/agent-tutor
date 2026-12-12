"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowCounterClockwiseIcon,
  ChalkboardTeacherIcon,
  CheckCircleIcon,
  SparkleIcon,
  PuzzlePieceIcon,
} from "@phosphor-icons/react/dist/ssr";
import { ArrowIsland, type WidgetEvent } from "@/components/arrow-island";

const COURSE_BOOT_MS = 12_000;

/**
 * A widget, framed.
 *
 * Two provenances share the frame and it says which: something the tutor
 * wrote seconds ago for this learner, or something the course ships for
 * everyone. The first is the more perishable, so it carries the louder mark.
 *
 * A course widget was checked when the course was built, so a failure to boot
 * is almost always the page being busy (the tutor compiling a widget of its
 * own at the same moment), not the code. It gets a longer deadline and one
 * quiet second try before the learner sees a failure.
 */
export function Island({
  kind,
  title,
  label,
  source,
  context,
  remountKey,
  onEvent,
  foot,
  widgetId,
}: {
  kind: "tutor" | "course";
  /** The tutor's emitWidget id, so the pane can find and scroll to it. */
  widgetId?: string;
  title: string;
  label: string;
  source: Record<string, string>;
  context: Record<string, unknown>;
  remountKey?: number;
  onEvent: (event: WidgetEvent) => void;
  foot?: ReactNode;
}) {
  const [retry, setRetry] = useState(0);
  const course = kind === "course";
  return (
    <section
      className="play-island ui-rise"
      data-kind={kind}
      data-widget-id={widgetId}
      aria-label={`Interactive: ${title}`}
    >
      <header className="play-island-head">
        <span className="play-island-icon" aria-hidden="true">
          {kind === "tutor" ? <SparkleIcon size={14} weight="fill" /> : <PuzzlePieceIcon size={14} weight="fill" />}
        </span>
        <span className="play-island-title">{title}</span>
        <span className="play-island-label">{label}</span>
      </header>
      <div className="play-island-body">
        <ArrowIsland
          key={`${remountKey ?? 0}-${retry}`}
          source={source}
          context={context}
          bootDeadlineMs={course || retry > 0 ? COURSE_BOOT_MS : undefined}
          onEvent={(e) => {
            // One quiet second try, with time to spare, before anyone hears of
            // a failure: a busy machine or a server still compiling misses the
            // first deadline, and reporting it bills a tutor turn for nothing.
            if (e.type === "error" && retry === 0) {
              setRetry(1);
              return;
            }
            onEvent(e);
          }}
        />
      </div>
      {foot && <p className="play-island-foot">{foot}</p>}
    </section>
  );
}

/**
 * A course check the learner finished on an earlier visit. Its widget would
 * start blank, so the frame says it is done and opens it again on request.
 */
export function FinishedIsland({
  title,
  score,
  shared,
  onAgain,
  onShare,
}: {
  title: string;
  score: { got: number; of: number } | null;
  shared: boolean;
  onAgain: () => void;
  onShare: () => void;
}) {
  return (
    <section className="play-island" data-kind="course" data-done="" aria-label={`Finished: ${title}`}>
      <header className="play-island-head">
        <span className="play-island-icon" aria-hidden="true">
          <CheckCircleIcon size={14} weight="fill" />
        </span>
        <span className="play-island-title">{title}</span>
        <span className="play-island-label">Done</span>
      </header>
      <div className="play-island-done">
        <span>
          {score ? `You got ${score.got} of ${score.of}.` : "You finished this check."}
          {shared ? " You went over it with your tutor." : ""}
        </span>
        <span className="play-island-done-actions">
          {!shared && (
            <button type="button" className="ui-btn ghost sm" onClick={onShare}>
              <ChalkboardTeacherIcon size={14} weight="fill" /> Talk it over with your tutor
            </button>
          )}
          <button type="button" className="ui-btn ghost sm" onClick={onAgain}>
            <ArrowCounterClockwiseIcon size={14} weight="bold" /> Try again
          </button>
        </span>
      </div>
    </section>
  );
}
