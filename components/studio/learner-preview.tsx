"use client";

import { useEffect, useState } from "react";
import {
  CaretLeftIcon,
  CaretRightIcon,
  CircleNotchIcon,
  DeviceMobileIcon,
  EyeIcon,
  MonitorIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { previewLesson, type PreviewLesson } from "@/app/actions/studio";
import { Markdown } from "@/components/markdown";
import { FigureFrame } from "@/components/figure-frame";
import { LessonHero } from "@/components/player/lesson-hero";
import type { Shape, Tone } from "@/lib/ui/course-theme";

export interface PreviewProps {
  courseId: string;
  lessons: { id: number; title: string; phaseTitle: string }[];
  initial: PreviewLesson | null;
  shape: Shape;
  tone: Tone;
}

/**
 * The learner view, rendered by the learner's own components.
 *
 * Same Markdown pipeline, same hero and `.play-prose` styles the player uses,
 * inside a desktop or phone frame. A separately maintained mock would drift, and
 * a preview that lies is worse than no preview.
 */
export function LearnerPreview({ courseId, lessons, initial, shape, tone }: PreviewProps) {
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

  const at = lessons.findIndex((l) => l.id === id);
  const prev = at > 0 ? lessons[at - 1] : undefined;
  const next = at >= 0 && at < lessons.length - 1 ? lessons[at + 1] : undefined;

  return (
    <div className="cs-pv">
      <div className="cs-pv-bar">
        <div className="cs-pv-nav">
          <button
            type="button"
            className="ui-icon-btn plain sm"
            disabled={!prev}
            onClick={() => prev && setId(prev.id)}
            aria-label="Previous lesson"
          >
            <CaretLeftIcon size={16} weight="bold" />
          </button>
          <label htmlFor="preview-lesson" className="sr-only">
            Lesson
          </label>
          <select
            id="preview-lesson"
            className="ui-select cs-pv-select"
            value={id ?? ""}
            onChange={(e) => setId(Number(e.target.value))}
          >
            {lessons.map((l) => (
              <option key={l.id} value={l.id}>
                {l.id}. {l.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="ui-icon-btn plain sm"
            disabled={!next}
            onClick={() => next && setId(next.id)}
            aria-label="Next lesson"
          >
            <CaretRightIcon size={16} weight="bold" />
          </button>
          {loading && <CircleNotchIcon size={16} className="cs-spin cs-pv-loading" aria-label="Loading" />}
        </div>
        <p className="cs-pv-note">
          <EyeIcon size={14} weight="fill" /> What a learner reads. The tutor is not attached here.
        </p>
        <div className="ui-segmented" role="group" aria-label="Viewport">
          <button type="button" aria-pressed={size === "desktop"} onClick={() => setSize("desktop")}>
            <MonitorIcon size={15} /> Desktop
          </button>
          <button type="button" aria-pressed={size === "mobile"} onClick={() => setSize("mobile")}>
            <DeviceMobileIcon size={15} /> Phone
          </button>
        </div>
      </div>

      <div className="cs-pv-stage">
        <div className={`cs-pv-viewport tone-${tone}`} data-size={size} data-loading={loading || undefined}>
          {error ? (
            <p className="cs-error" role="alert">
              <WarningCircleIcon size={16} />
              <span>{error}</span>
            </p>
          ) : lesson ? (
            <article className="play-lesson-body" key={lesson.id}>
              <LessonHero
                shape={shape}
                phaseTitle={lesson.phaseTitle}
                lessonId={lesson.id}
                minutes={lesson.estimatedMinutes}
                title={lesson.title}
                objectives={lesson.objectives}
              />
              {lesson.figures.map((f) => (
                <FigureFrame key={f.id} figure={f} />
              ))}
              <div className="play-prose">
                <Markdown>{lesson.content}</Markdown>
              </div>
              {lesson.exercise && (
                <section className="cs-pv-exercise">
                  <span className="ui-kicker">Exercise</span>
                  <h2>{lesson.exercise.title}</h2>
                  <p>{lesson.exercise.instructions}</p>
                  <p className="ui-hint">Learners write and run their code here, against the real tests.</p>
                </section>
              )}
            </article>
          ) : (
            <div className="play-skeleton" aria-hidden="true">
              <span className="ui-skeleton" style={{ height: 210, borderRadius: 24 }} />
              {[94, 88, 96, 72].map((w, i) => (
                <span key={i} className="ui-skeleton" style={{ width: `${w}%`, height: 12 }} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
