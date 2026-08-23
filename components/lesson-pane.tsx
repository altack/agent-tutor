"use client";

import { ArrowIsland, type WidgetEvent } from "@/components/arrow-island";
import type { WidgetMount } from "@/components/session-shell";

export interface LessonPaneProps {
  widget: WidgetMount | null;
  onWidgetEvent: (event: WidgetEvent) => void;
  courseName: string;
}

/**
 * The only Arrow surface. Everything we author is React; everything Claude
 * authors is Arrow, and the rule stays that clean — the moment we hand-write
 * Arrow components or ask the agent to emit React, both halves of the rationale
 * collapse.
 *
 * Widgets are replaced wholesale on source change, never patched. `key` forces
 * a fresh island per emission, which is what the sandbox's lack of a dispose
 * handle requires anyway.
 */
export function LessonPane({ widget, onWidgetEvent, courseName }: LessonPaneProps) {
  return (
    <section className="lesson-pane">
      {widget ? (
        <>
          <h2>{widget.title}</h2>
          <ArrowIsland
            key={widget.key}
            source={widget.source}
            context={widget.context}
            onEvent={onWidgetEvent}
          />
          {/* key 0 is the widget restored from history on page load; anything
              else was emitted live this session. Saying "just now" about a
              widget from before a refresh would simply be untrue. */}
          <p className="muted small">
            {widget.key === 0
              ? "Restored from earlier in this session. Its own state resets on reload — the tutor's memory of it does not."
              : "Built for you just now. Interacting with it tells the tutor something a chat message would not have."}
          </p>
        </>
      ) : (
        <>
          <h2>{courseName}</h2>
          <p className="muted">
            Ask the tutor to start, or pick a command. When a concept is easier
            shown than told, a live widget appears here.
          </p>
        </>
      )}
    </section>
  );
}
