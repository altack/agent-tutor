"use client";

export interface ProgressRailProps {
  courseName: string;
  snapshotVersion: string;
  phases: { id: string; title: string; lessons: { id: number; title: string }[] }[];
  progress: {
    currentLesson: number;
    currentPhase: number;
    completedLessons: number[];
    runningExample: string | null;
  };
}

export function ProgressRail({
  courseName,
  snapshotVersion,
  phases,
  progress,
}: ProgressRailProps) {
  const total = phases.reduce((n, p) => n + p.lessons.length, 0);
  const done = progress.completedLessons.length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const completed = new Set(progress.completedLessons);

  return (
    <aside className="rail">
      <h3>Course</h3>
      <p style={{ margin: "0 0 2px", fontWeight: 600 }}>{courseName}</p>
      {/* Pinned for the life of the session — a refresh mid-course would swap
          the curriculum under the learner and miss the whole prompt cache. */}
      <p className="muted small" style={{ margin: "0 0 10px" }}>
        v{snapshotVersion} · pinned
      </p>

      <h3>Progress</h3>
      <div className="bar">
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="muted small" style={{ marginTop: -12 }}>
        {done} of {total} lessons
        {progress.runningExample ? ` · ${progress.runningExample}` : ""}
      </p>

      {phases.map((phase) => (
        <div key={phase.id}>
          <h3>
            Phase {phase.id} — {phase.title}
          </h3>
          <ol>
            {phase.lessons.map((l) => (
              <li
                key={l.id}
                className={[
                  completed.has(l.id) ? "done" : "",
                  l.id === progress.currentLesson ? "current" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                title={l.title}
              >
                {l.id}. {l.title}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </aside>
  );
}
