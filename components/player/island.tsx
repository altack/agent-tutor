"use client";

import type { ReactNode } from "react";
import { SparkleIcon, PuzzlePieceIcon } from "@phosphor-icons/react/dist/ssr";
import { ArrowIsland, type WidgetEvent } from "@/components/arrow-island";

/**
 * A widget, framed.
 *
 * Two provenances share the frame and it says which: something the tutor
 * wrote seconds ago for this learner, or something the course ships for
 * everyone. The first is the more perishable, so it carries the louder mark.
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
        <ArrowIsland key={remountKey} source={source} context={context} onEvent={onEvent} />
      </div>
      {foot && <p className="play-island-foot">{foot}</p>}
    </section>
  );
}
