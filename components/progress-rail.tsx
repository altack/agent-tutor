"use client";

import { CheckIcon, PresentationIcon } from "@phosphor-icons/react/dist/ssr";
import { percent } from "@/lib/format";

export interface RailPhase {
  id: string;
  title: string;
  lessons: { id: number; title: string }[];
}

export interface ProgressRailProps {
  phases: RailPhase[];
  progress: {
    currentLesson: number;
    currentPhase: number;
    completedLessons: number[];
    runningExample: string | null;
  };
  /** What the reading pane shows. Not necessarily what the tutor is teaching. */
  viewingLesson: number;
  onSelect: (lessonId: number) => void;
}

/**
 * The curriculum.
 *
 * Two positions are marked, because they are genuinely two different things:
 * the lesson being read, and the lesson the tutor is teaching. The old rail
 * showed one marker for both, which is why clicking around felt like it was
 * losing your place. Clicking here changes what you read; progress stays the
 * tutor's to write.
 */
export function ProgressRail({ phases, progress, viewingLesson, onSelect }: ProgressRailProps) {
  const total = phases.reduce((n, p) => n + p.lessons.length, 0);
  const done = progress.completedLessons.length;
  const pct = percent(done, total);
  const completed = new Set(progress.completedLessons);

  return (
    <nav className="rail" aria-label="Curriculum">
      <div className="rail-head">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="nano faint" style={{ letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: 600 }}>
            Curriculum
          </span>
          <span className="nano faint num">
            {done}/{total}
          </span>
        </div>
        <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Course progress">
          <span style={{ width: `${pct}%` }} />
        </div>
        {progress.runningExample && (
          <p className="nano faint">Running example: {progress.runningExample}</p>
        )}
      </div>

      {phases.map((phase) => (
        <div className="rail-phase" key={phase.id}>
          <div className="rail-phase-title">
            <span>{phase.title}</span>
          </div>
          <ol className="rail-list">
            {phase.lessons.map((l) => {
              const isDone = completed.has(l.id);
              const isTeaching = l.id === progress.currentLesson;
              return (
                <li key={l.id}>
                  <button
                    type="button"
                    className="rail-lesson"
                    data-viewing={l.id === viewingLesson}
                    data-done={isDone}
                    aria-current={l.id === viewingLesson ? "true" : undefined}
                    onClick={() => onSelect(l.id)}
                  >
                    <span className="rail-n" aria-hidden="true">
                      {isDone ? <CheckIcon size={11} weight="bold" /> : l.id}
                    </span>
                    <span>
                      {l.title}
                      {isDone && <span className="sr-only"> (completed)</span>}
                      {isTeaching && (
                        <span className="rail-teaching-flag">
                          <PresentationIcon size={11} weight="fill" />
                          Tutor is here
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </nav>
  );
}
