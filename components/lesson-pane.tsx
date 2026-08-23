"use client";

import { useEffect, useState, useTransition } from "react";
import { ArrowIsland, type WidgetEvent } from "@/components/arrow-island";
import { Markdown } from "@/components/markdown";
import { fetchLesson, type LessonView } from "@/app/actions/course";
import type { WidgetMount } from "@/components/session-shell";

export interface LessonPaneProps {
  courseId: string;
  courseName: string;
  lessonId: number;
  widget: WidgetMount | null;
  onWidgetEvent: (event: WidgetEvent) => void;
  onNavigate: (lessonId: number) => void;
  onAskTutor: (text: string) => void;
}

/**
 * The reading surface, and the only place Arrow runs.
 *
 * Two kinds of content share it and they are not the same thing: the lesson
 * body is course material read from the pinned snapshot, while a widget is
 * something the tutor wrote seconds ago for this learner. The widget sits above
 * the prose because it is the more perishable of the two — it was emitted in
 * response to something that just happened.
 */
export function LessonPane({
  courseId,
  courseName,
  lessonId,
  widget,
  onWidgetEvent,
  onNavigate,
  onAskTutor,
}: LessonPaneProps) {
  const [lesson, setLesson] = useState<LessonView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    startTransition(() => {
      void fetchLesson({ courseId, lessonId })
        .then((l) => {
          if (!cancelled) setLesson(l);
        })
        .catch((e) => {
          if (!cancelled) setError(String(e instanceof Error ? e.message : e));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    });
    return () => {
      cancelled = true;
    };
  }, [courseId, lessonId]);

  return (
    <div className="lesson-pane">
      {widget && (
        <section aria-label="Interactive widget">
          <div className="eyebrow" style={{ marginBottom: 8 }}>
            {widget.key === 0 ? "Restored widget" : "Built for you just now"}
          </div>
          <h2 style={{ marginBottom: 4 }}>{widget.title}</h2>
          <ArrowIsland
            key={widget.key}
            source={widget.source}
            context={widget.context}
            onEvent={onWidgetEvent}
          />
          <p className="xs faint" style={{ marginBottom: 34 }}>
            {widget.key === 0
              ? "Restored from earlier in this session. Its own state resets on reload — the tutor's memory of it does not."
              : "Interacting with it tells the tutor something a chat message would not have."}
          </p>
        </section>
      )}

      {error && (
        <div className="notice bad">
          Could not load this lesson: {error}
        </div>
      )}

      {!lesson && loading && <p className="faint">Loading lesson…</p>}

      {lesson && (
        <article>
          <header className="lesson-head">
            <div className="eyebrow">
              {lesson.phaseTitle} · Lesson {lesson.id} · {lesson.estimatedMinutes} min
            </div>
            <h1 style={{ fontSize: "1.9rem", margin: "6px 0 14px" }}>{lesson.title}</h1>

            {lesson.objectives.length > 0 && (
              <div className="card" style={{ padding: 16 }}>
                <div className="eyebrow" style={{ marginBottom: 8 }}>
                  By the end you can
                </div>
                <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
                  {lesson.objectives.map((o) => (
                    <li key={o}>{o}</li>
                  ))}
                </ul>
              </div>
            )}
          </header>

          <Markdown>{lesson.content}</Markdown>

          {lesson.exercise && (
            <div className="card" style={{ marginTop: 28 }}>
              <div className="eyebrow" style={{ marginBottom: 6 }}>
                Exercise
              </div>
              <h3 style={{ marginBottom: 6 }}>{lesson.exercise.title}</h3>
              <p className="small muted">{lesson.exercise.instructions}</p>
              <button
                className="btn-sm"
                onClick={() =>
                  onAskTutor(`Let's do the exercise for lesson ${lesson.id}.`)
                }
              >
                Work through it with the tutor
              </button>
            </div>
          )}

          <div className="lesson-nav">
            <button
              className="btn-sm"
              disabled={lesson.prevId === null}
              onClick={() => lesson.prevId && onNavigate(lesson.prevId)}
            >
              ← Previous
            </button>
            <button
              className="btn-sm"
              disabled={lesson.nextId === null}
              onClick={() => lesson.nextId && onNavigate(lesson.nextId)}
            >
              Next →
            </button>
            <span className="spacer" style={{ flex: 1 }} />
            <button
              className="btn-sm primary"
              onClick={() => onAskTutor(`Teach me lesson ${lesson.id}: ${lesson.title}`)}
            >
              Teach me this
            </button>
          </div>
        </article>
      )}

      {!lesson && !loading && !error && (
        <div className="empty">
          <strong>{courseName}</strong>
          <span className="small">Pick a lesson, or ask the tutor to start.</span>
        </div>
      )}
    </div>
  );
}
