"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  NotePencilIcon,
  SparkleIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { ArrowIsland, type WidgetEvent } from "@/components/arrow-island";
import { FigureFrame } from "@/components/figure-frame";
import { ExercisePanel, type ExerciseRun } from "@/components/exercise-panel";
import { Markdown } from "@/components/markdown";
import { fetchLesson, type LessonView } from "@/app/actions/course";
import type { WidgetMount } from "@/components/session-shell";

export interface LessonPaneProps {
  courseId: string;
  courseName: string;
  lessonId: number;
  completed: boolean;
  widget: WidgetMount | null;
  /** The most recent graded run, whichever exercise it belongs to. */
  exerciseRun: ExerciseRun | null;
  onWidgetEvent: (event: WidgetEvent, widgetTitle: string, widgetId?: string) => void;
  onNavigate: (lessonId: number) => void;
  onAskTutor: (text: string) => void;
  onSubmitExercise: (exerciseId: string, code: string) => void;
  onNote: (lessonId: number, text: string) => void;
}

/**
 * The reading surface, and the only place Arrow runs.
 *
 * Three kinds of content share it and they are not the same thing. The lesson
 * body is course material read from the pinned snapshot; a widget is something
 * the tutor wrote seconds ago for this learner; the exercise is the learner's
 * own work. The widget sits above the prose because it is the most perishable
 * of the three, and the exercise sits below it because you do the exercise
 * after the reading.
 */
export function LessonPane({
  courseId,
  courseName,
  lessonId,
  completed,
  widget,
  exerciseRun,
  onWidgetEvent,
  onNavigate,
  onAskTutor,
  onSubmitExercise,
  onNote,
}: LessonPaneProps) {
  const [lesson, setLesson] = useState<LessonView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [noting, setNoting] = useState(false);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchLesson({ courseId, lessonId })
      .then((l) => {
        if (!cancelled) setLesson(l);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [courseId, lessonId]);

  // A new lesson scrolls the reader back to the top; carrying the old scroll
  // position into a different document is disorienting.
  useEffect(() => {
    setNoting(false);
    setDraft("");
    document.querySelector(".reader")?.scrollTo({ top: 0 });
  }, [lessonId]);

  return (
    <div className="reader-inner">
      {widget?.slot === "reader" && (
        <section className="island" aria-label={`Interactive: ${widget.title}`}>
          <div className="island-head">
            <SparkleIcon size={15} weight="fill" style={{ color: "var(--accent)" }} />
            <span className="island-title">{widget.title}</span>
            <span className="spacer" />
            <span className="nano faint">
              {widget.key === 0 ? "Restored" : "Built for you just now"}
            </span>
          </div>
          <div className="island-body">
            <ArrowIsland
              key={widget.key}
              source={widget.source}
              context={widget.context}
              onEvent={(e) => onWidgetEvent(e, widget.title, widget.id)}
            />
          </div>
          <p className="island-foot">
            {widget.key === 0
              ? "Restored from earlier in this session. Its own state resets on reload; the tutor's memory of it does not."
              : "Answer or explore here — it reaches the tutor the same way typing does."}
          </p>
        </section>
      )}

      {error && (
        <p className="notice notice-danger" role="alert">
          <WarningCircleIcon size={16} />
          <span>
            <strong>Could not load this lesson.</strong> {error}
          </span>
        </p>
      )}

      {loading && !lesson && <LessonSkeleton />}

      {lesson && (
        <article>
          <header className="lesson-head">
            <p className="micro faint">
              {lesson.phaseTitle} · Lesson {lesson.id} · {lesson.estimatedMinutes} min
            </p>
            <h1>{lesson.title}</h1>

            {lesson.objectives.length > 0 && (
              <div className="objectives">
                <p className="nano faint" style={{ letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: 600 }}>
                  By the end you can
                </p>
                <ul>
                  {lesson.objectives.map((o) => (
                    <li key={o}>
                      <CheckIcon size={13} weight="bold" />
                      <span>{o}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </header>

          {/* Built in advance by the builder with the Anatomy skill: the
              lesson's idea as a machine you can watch. Ahead of the prose,
              because the object is meant to be the mental model the prose
              then names. */}
          {lesson.figures.map((f) => (
            <FigureFrame key={f.id} figure={f} />
          ))}

          <Markdown>{lesson.content}</Markdown>

          {/* Widgets the COURSE ships, as opposed to the one the tutor may have
              written above. They sit after the prose because they illustrate
              what was just read, and they are part of the lesson rather than a
              reaction to this learner — so they carry no "built for you just
              now" framing. Until now nothing rendered these at all: the seed
              course has shipped one since Phase 0 and no learner had seen it. */}
          {lesson.widgets.map((w) => (
            <section className="island" key={w.id} aria-label={`Interactive: ${w.title}`}>
              <div className="island-head">
                <SparkleIcon size={15} weight="fill" style={{ color: "var(--accent)" }} />
                <span className="island-title">{w.title}</span>
                <span className="spacer" />
                <span className="nano faint">Part of this lesson</span>
              </div>
              <div className="island-body">
                <ArrowIsland
                  source={w.source}
                  context={w.context}
                  onEvent={(e) => onWidgetEvent(e, w.title, w.id)}
                />
              </div>
            </section>
          ))}

          {lesson.exercise && (
            <ExercisePanel
              // The editor belongs to one exercise. Keying it means moving
              // lessons builds a new one rather than re-pointing the old one at
              // different code.
              key={lesson.exercise.id}
              exercise={lesson.exercise}
              lessonId={lesson.id}
              run={exerciseRun}
              // A widget the tutor addressed to the exercise renders inside the
              // panel rather than at the top of the pane, so the learner answers
              // beside the editor instead of scrolling away from it.
              check={widget?.slot === "exercise" ? widget : null}
              onWidgetEvent={onWidgetEvent}
              onSubmit={onSubmitExercise}
              onAskTutor={onAskTutor}
            />
          )}

          {noting ? (
            <div className="stack-3" style={{ marginTop: "var(--s6)" }}>
              <label className="field-label" htmlFor="lesson-note">
                Note on lesson {lesson.id}
              </label>
              <textarea
                id="lesson-note"
                className="textarea"
                rows={3}
                autoFocus
                value={draft}
                maxLength={2000}
                placeholder="What you want to remember from this."
                onChange={(e) => setDraft(e.target.value)}
              />
              <div className="cluster-tight">
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={!draft.trim()}
                  onClick={() => {
                    onNote(lesson.id, draft.trim());
                    setDraft("");
                    setNoting(false);
                  }}
                >
                  Save note
                </button>
                <button type="button" className="btn btn-sm btn-quiet" onClick={() => setNoting(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          <nav className="lesson-foot" aria-label="Lesson navigation">
            <button
              type="button"
              className="btn btn-sm"
              disabled={lesson.prevId === null}
              onClick={() => lesson.prevId && onNavigate(lesson.prevId)}
            >
              <ArrowLeftIcon size={14} />
              Previous
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={lesson.nextId === null}
              onClick={() => lesson.nextId && onNavigate(lesson.nextId)}
            >
              Next
              <ArrowRightIcon size={14} />
            </button>

            <span className="spacer" />

            {!noting && (
              <button type="button" className="btn btn-sm btn-quiet" onClick={() => setNoting(true)}>
                <NotePencilIcon size={14} />
                Note
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() =>
                onAskTutor(
                  completed
                    ? `Give me a harder question on lesson ${lesson.id}: ${lesson.title}`
                    : `Teach me lesson ${lesson.id}: ${lesson.title}`,
                )
              }
            >
              {completed ? "Test me on this" : "Teach me this"}
            </button>
          </nav>
        </article>
      )}

      {!lesson && !loading && !error && (
        <div className="empty">
          <h2 className="title-m">{courseName}</h2>
          <p className="small dim">Pick a lesson from the curriculum, or ask the tutor to start.</p>
        </div>
      )}
    </div>
  );
}

/** Matches the real lesson shape rather than spinning. */
function LessonSkeleton() {
  return (
    <div aria-hidden="true" className="stack-4">
      <span className="skeleton skeleton-line" style={{ width: 180, height: 9 }} />
      <span className="skeleton" style={{ width: "76%", height: 34 }} />
      <span className="skeleton" style={{ width: "100%", height: 78 }} />
      <div className="stack-2" style={{ marginTop: "var(--s4)" }}>
        {[96, 88, 92, 70, 84, 60].map((w, i) => (
          <span key={i} className="skeleton skeleton-line" style={{ width: `${w}%` }} />
        ))}
      </div>
    </div>
  );
}
