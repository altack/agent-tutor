"use client";

export interface RailPhase {
  id: string;
  title: string;
  lessons: { id: number; title: string }[];
}

export interface ProgressRailProps {
  courseName: string;
  snapshotVersion: string;
  phases: RailPhase[];
  progress: {
    currentLesson: number;
    currentPhase: number;
    completedLessons: number[];
    runningExample: string | null;
  };
  /** Lesson currently open in the reading pane — not necessarily the taught one. */
  viewingLesson: number;
  onSelect: (lessonId: number) => void;
}

export function ProgressRail({
  courseName,
  snapshotVersion,
  phases,
  progress,
  viewingLesson,
  onSelect,
}: ProgressRailProps) {
  const total = phases.reduce((n, p) => n + p.lessons.length, 0);
  const done = progress.completedLessons.length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const completed = new Set(progress.completedLessons);

  return (
    <nav className="rail" aria-label="Curriculum">
      <div className="course-name">{courseName}</div>
      {/* Pinned for the life of the session — a refresh mid-course would swap
          the curriculum under the learner and miss the whole prompt cache. */}
      <div className="xs faint" style={{ marginBottom: 14 }}>
        v{snapshotVersion} · pinned
      </div>

      <div className="bar" style={{ marginBottom: 7 }}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="xs muted" style={{ marginBottom: 4 }}>
        {done} of {total} lessons · {pct}%
      </div>
      {progress.runningExample && (
        <div className="xs faint">Running example: {progress.runningExample}</div>
      )}

      {phases.map((phase) => (
        <div className="phase" key={phase.id}>
          <div className="phase-title">
            Phase {phase.id} — {phase.title}
          </div>
          <ol>
            {phase.lessons.map((l) => (
              <li key={l.id}>
                <button
                  className="lesson"
                  data-current={l.id === viewingLesson}
                  data-done={completed.has(l.id)}
                  aria-current={l.id === viewingLesson ? "true" : undefined}
                  onClick={() => onSelect(l.id)}
                >
                  <span className="n">
                    {completed.has(l.id) ? "✓" : l.id}
                  </span>
                  <span>{l.title}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </nav>
  );
}
