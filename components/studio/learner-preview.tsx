"use client";

import { useEffect, useState } from "react";
import { CheckIcon, EyeIcon, WarningCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { previewLesson, type PreviewLesson } from "@/app/actions/studio";
import { Markdown } from "@/components/markdown";
import { FigureFrame } from "@/components/figure-frame";

export interface PreviewProps {
  courseId: string;
  lessons: { id: number; title: string; phaseTitle: string }[];
  initial: PreviewLesson | null;
}

/**
 * The learner view, rendered by the learner's own components.
 *
 * Same Markdown pipeline, same `.prose` and `.lesson-head` styles the player
 * uses, inside a resizable frame. A separately maintained mock would drift, and
 * a preview that lies is worse than no preview.
 */
export function LearnerPreview({ courseId, lessons, initial }: PreviewProps) {
  const [size, setSize] = useState<"desktop" | "mobile">("desktop");
  const [id, setId] = useState<number | null>(initial?.id ?? lessons[0]?.id ?? null);
  const [lesson, setLesson] = useState<PreviewLesson | null>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (id === null || id === lesson?.id) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void previewLesson(courseId, id)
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
  }, [id, courseId, lesson?.id]);

  return (
    <div className="preview-frame">
      <div className="preview-bar">
        <EyeIcon size={14} weight="fill" />
        Preview. This is what a learner reads.
        <div className="segmented" role="group" aria-label="Viewport">
          <button type="button" aria-pressed={size === "desktop"} onClick={() => setSize("desktop")}>
            Desktop
          </button>
          <button type="button" aria-pressed={size === "mobile"} onClick={() => setSize("mobile")}>
            Mobile
          </button>
        </div>
      </div>

      <div className="row" style={{ padding: "var(--s3) var(--s4)", borderBottom: "1px solid var(--line)" }}>
        <label htmlFor="preview-lesson" className="micro faint">
          Lesson
        </label>
        <select
          id="preview-lesson"
          className="select"
          style={{ width: "auto", maxWidth: 460, minHeight: 32, paddingBlock: 4 }}
          value={id ?? ""}
          onChange={(e) => setId(Number(e.target.value))}
        >
          {lessons.map((l) => (
            <option key={l.id} value={l.id}>
              {l.id}. {l.title}
            </option>
          ))}
        </select>
        {loading && <span className="micro faint">Loading</span>}
      </div>

      <div className="preview-stage">
        <div className="preview-viewport" data-size={size}>
          {error ? (
            <p className="notice notice-danger" style={{ margin: "var(--s5)" }} role="alert">
              <WarningCircleIcon size={16} />
              <span>{error}</span>
            </p>
          ) : lesson ? (
            <div className="reader-inner" style={{ paddingBlock: "var(--s6)" }}>
              <header className="lesson-head">
                <p className="micro faint">
                  {lesson.phaseTitle} · Lesson {lesson.id} · {lesson.estimatedMinutes} min
                </p>
                <h1>{lesson.title}</h1>
                {lesson.objectives.length > 0 && (
                  <div className="objectives">
                    <p
                      className="nano faint"
                      style={{ letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: 600 }}
                    >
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

              {lesson.figures.map((f) => (
                <FigureFrame key={f.id} figure={f} />
              ))}

              <Markdown>{lesson.content}</Markdown>

              {lesson.exercise && (
                <section className="exercise">
                  <p
                    className="nano faint"
                    style={{ letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: 600 }}
                  >
                    Exercise
                  </p>
                  <h2 className="title-m">{lesson.exercise.title}</h2>
                  <p className="small dim">{lesson.exercise.instructions}</p>
                </section>
              )}
            </div>
          ) : (
            <div className="reader-inner stack-3" style={{ paddingBlock: "var(--s6)" }} aria-hidden="true">
              <span className="skeleton" style={{ width: "70%", height: 30 }} />
              {[94, 88, 96, 72].map((w, i) => (
                <span key={i} className="skeleton skeleton-line" style={{ width: `${w}%` }} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
