"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowClockwiseIcon,
  ArrowsOutLineVerticalIcon,
  BarbellIcon,
  CaretRightIcon,
  CheckIcon,
  DotsSixVerticalIcon,
  InfoIcon,
  MagicWandIcon,
  ScissorsIcon,
  StackPlusIcon,
  TargetIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import {
  readRevisions,
  writeRevisions,
  type Revision,
} from "@/lib/studio/revisions";
import { duration, plural } from "@/lib/format";

export interface WorkLesson {
  id: number;
  title: string;
  minutes: number;
  objectives: string[];
  sources: string[];
  hasExercise: boolean;
  chars: number;
}

export interface WorkPhase {
  id: string;
  title: string;
  lessons: WorkLesson[];
}

export interface CurriculumWorkspaceProps {
  courseId: string;
  phases: WorkPhase[];
  /** Maps a source uri to its display name, for the provenance panel. */
  sourceNames: Record<string, string>;
  version: string;
}

/**
 * The curriculum.
 *
 * Structure can be rearranged here directly, but a published snapshot is
 * immutable and only the builder process can write one. So a move is a
 * proposal: the view updates immediately, the row is marked, and the change is
 * queued as an instruction for the next version. Nothing here silently edits
 * what learners are currently being taught, and the banner says so rather than
 * leaving the creator to discover it.
 */
export function CurriculumWorkspace({
  courseId,
  phases,
  sourceNames,
  version,
}: CurriculumWorkspaceProps) {
  const byId = useMemo(() => {
    const m = new Map<number, WorkLesson>();
    for (const p of phases) for (const l of p.lessons) m.set(l.id, l);
    return m;
  }, [phases]);

  const built = useMemo(
    () => Object.fromEntries(phases.map((p) => [p.id, p.lessons.map((l) => l.id)])),
    [phases],
  );

  const [order, setOrder] = useState<Record<string, number[]>>(built);
  const [open, setOpen] = useState<Set<string>>(() => new Set(phases.map((p) => p.id)));
  const [selected, setSelected] = useState<number | null>(phases[0]?.lessons[0]?.id ?? null);
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [dragging, setDragging] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: number; after: boolean } | null>(null);

  useEffect(() => setRevisions(readRevisions(courseId)), [courseId]);

  const queue = useCallback(
    (r: Omit<Revision, "id">) => {
      setRevisions((prev) => {
        // Same instruction twice is a misclick, not two requests.
        if (prev.some((x) => x.instruction === r.instruction)) return prev;
        const next = [...prev, { ...r, id: `${Date.now()}-${prev.length}` }];
        writeRevisions(courseId, next);
        return next;
      });
    },
    [courseId],
  );

  const moved = useMemo(() => {
    const out = new Set<number>();
    for (const [phaseId, ids] of Object.entries(order)) {
      const original = built[phaseId] ?? [];
      ids.forEach((id, i) => {
        if (original[i] !== id) out.add(id);
      });
    }
    return out;
  }, [order, built]);

  const reorder = (phaseId: string, from: number, toBefore: number, after: boolean) => {
    setOrder((prev) => {
      const ids = [...(prev[phaseId] ?? [])];
      const fromIdx = ids.indexOf(from);
      if (fromIdx < 0) return prev;
      ids.splice(fromIdx, 1);
      let target = ids.indexOf(toBefore);
      if (target < 0) return prev;
      if (after) target += 1;
      ids.splice(target, 0, from);
      return { ...prev, [phaseId]: ids };
    });

    const a = byId.get(from);
    const b = byId.get(toBefore);
    if (a && b) {
      queue({
        label: `Move "${a.title}" ${after ? "after" : "before"} "${b.title}"`,
        instruction: `Place the lesson "${a.title}" ${after ? "after" : "before"} "${b.title}" in the sequence.`,
        scope: "Curriculum order",
      });
    }
  };

  /** Keyboard equivalent of the drag, on the grip. */
  const nudge = (phaseId: string, id: number, dir: -1 | 1) => {
    const ids = order[phaseId] ?? [];
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    const neighbour = ids[j];
    if (neighbour === undefined) return;
    reorder(phaseId, id, neighbour, dir === 1);
  };

  const dirty = moved.size > 0 || revisions.length > 0;
  const lesson = selected !== null ? byId.get(selected) : undefined;
  const totalLessons = phases.reduce((n, p) => n + p.lessons.length, 0);
  const totalMinutes = phases.reduce(
    (n, p) => n + p.lessons.reduce((m, l) => m + l.minutes, 0),
    0,
  );

  return (
    <>
      {dirty && (
        <p className="notice notice-warn" style={{ marginBottom: "var(--s5)" }} role="status">
          <InfoIcon size={16} />
          <span>
            <strong>
              {plural(revisions.length, "change")} queued for the next version.
            </strong>{" "}
            v{version} is frozen and is what learners see right now. Nothing here
            is applied until you build.{" "}
            <Link href={`/studio/${courseId}/sources#build`} style={{ textDecoration: "underline" }}>
              Review and build
            </Link>
          </span>
        </p>
      )}

      <div className="editor">
        <div className="editor-canvas" style={{ maxWidth: 720 }}>
          <div className="row" style={{ marginBottom: "var(--s4)" }}>
            <p className="small dim">
              {plural(phases.length, "phase")} · {plural(totalLessons, "lesson")} ·{" "}
              {duration(totalMinutes)}
            </p>
            <span className="spacer" />
            {moved.size > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-quiet"
                onClick={() => setOrder(built)}
              >
                <ArrowClockwiseIcon size={13} />
                Reset to built order
              </button>
            )}
          </div>

          <div className="curric-work">
            {phases.map((phase, pi) => {
              const ids = order[phase.id] ?? [];
              const mins = ids.reduce((m, id) => m + (byId.get(id)?.minutes ?? 0), 0);
              const isOpen = open.has(phase.id);
              return (
                <section className="module" key={phase.id} data-open={isOpen}>
                  <div className="module-head">
                    <button
                      type="button"
                      className="module-toggle"
                      aria-expanded={isOpen}
                      aria-label={isOpen ? `Collapse ${phase.title}` : `Expand ${phase.title}`}
                      onClick={() =>
                        setOpen((prev) => {
                          const next = new Set(prev);
                          if (next.has(phase.id)) next.delete(phase.id);
                          else next.add(phase.id);
                          return next;
                        })
                      }
                    >
                      <CaretRightIcon size={14} weight="bold" />
                    </button>
                    <span className="module-n">{String(pi + 1).padStart(2, "0")}</span>
                    <h2 className="module-title truncate">{phase.title}</h2>
                    <span className="module-stats">
                      <span>{plural(ids.length, "lesson")}</span>
                      <span>{duration(mins)}</span>
                    </span>
                  </div>

                  {isOpen && (
                    <div className="module-lessons">
                      {ids.map((id) => {
                        const l = byId.get(id);
                        if (!l) return null;
                        return (
                          <div
                            key={id}
                            className="lesson-row"
                            data-selected={selected === id}
                            data-dragging={dragging === id}
                            data-dropbefore={dropTarget?.id === id && !dropTarget.after}
                            data-dropafter={dropTarget?.id === id && dropTarget.after}
                            onDragOver={(e) => {
                              if (dragging === null) return;
                              e.preventDefault();
                              const box = e.currentTarget.getBoundingClientRect();
                              setDropTarget({
                                id,
                                after: e.clientY > box.top + box.height / 2,
                              });
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (dragging !== null && dropTarget && dragging !== dropTarget.id) {
                                reorder(phase.id, dragging, dropTarget.id, dropTarget.after);
                              }
                              setDragging(null);
                              setDropTarget(null);
                            }}
                          >
                            <button
                              type="button"
                              className="grip"
                              draggable
                              aria-label={`Reorder ${l.title}. Use alt with the up and down arrows.`}
                              title="Drag, or alt with the arrow keys"
                              onDragStart={() => setDragging(id)}
                              onDragEnd={() => {
                                setDragging(null);
                                setDropTarget(null);
                              }}
                              onKeyDown={(e) => {
                                if (!e.altKey) return;
                                if (e.key === "ArrowUp") {
                                  e.preventDefault();
                                  nudge(phase.id, id, -1);
                                } else if (e.key === "ArrowDown") {
                                  e.preventDefault();
                                  nudge(phase.id, id, 1);
                                }
                              }}
                            >
                              <DotsSixVerticalIcon size={14} />
                            </button>

                            <span className="lesson-n">{l.id}</span>

                            <button
                              type="button"
                              className="lesson-name truncate"
                              style={{
                                border: 0,
                                background: "none",
                                padding: 0,
                                textAlign: "left",
                                cursor: "pointer",
                                font: "inherit",
                              }}
                              onClick={() => setSelected(id)}
                            >
                              {l.title}
                              {moved.has(id) && (
                                <span
                                  className="nano"
                                  style={{ color: "var(--warn)", marginLeft: 8, fontWeight: 600 }}
                                >
                                  moved
                                </span>
                              )}
                            </button>

                            <span className="lesson-mins">
                              {l.hasExercise && (
                                <BarbellIcon
                                  size={12}
                                  style={{ display: "inline", marginRight: 6, verticalAlign: "-1px" }}
                                />
                              )}
                              {l.minutes}m
                            </span>
                            <span />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>

        <aside className="inspector">
          {lesson ? (
            <>
              <div className="inspector-group">
                <h3>Lesson {lesson.id}</h3>
                <p className="small strong">{lesson.title}</p>
                <p className="micro faint">
                  {lesson.minutes} min · {lesson.chars.toLocaleString()} characters
                  {lesson.hasExercise ? " · has an exercise" : ""}
                </p>
                {lesson.chars < 400 && (
                  <p className="notice notice-warn" style={{ padding: "8px 10px" }}>
                    <WarningCircleIcon size={14} />
                    <span className="micro">
                      Nearly empty. Usually the mapped sources did not cover the
                      objective.
                    </span>
                  </p>
                )}
              </div>

              {lesson.objectives.length > 0 && (
                <div className="inspector-group">
                  <h3>Outcomes</h3>
                  <ul className="stack-2" style={{ listStyle: "none" }}>
                    {lesson.objectives.map((o) => (
                      <li key={o} className="micro dim" style={{ display: "flex", gap: 6 }}>
                        <CheckIcon size={12} style={{ color: "var(--accent)", marginTop: 3, flex: "0 0 auto" }} />
                        {o}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="inspector-group">
                <h3>Written from</h3>
                {lesson.sources.length === 0 ? (
                  <p className="micro faint">
                    The builder recorded no sources for this lesson, so its
                    provenance cannot be shown.
                  </p>
                ) : (
                  <ul className="stack-2" style={{ listStyle: "none" }}>
                    {lesson.sources.map((s) => (
                      <li key={s} className="micro dim truncate">
                        {sourceNames[s] ?? s}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="inspector-group">
                <h3>Ask the next build to</h3>
                <div className="ai-actions">
                  {lessonActions(lesson).map((a) => (
                    <button
                      key={a.label}
                      type="button"
                      className="ai-action"
                      onClick={() =>
                        queue({ label: a.label, instruction: a.instruction, scope: lesson.title })
                      }
                    >
                      <a.icon size={14} />
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="inspector-group">
              <h3>Nothing selected</h3>
              <p className="micro faint">Pick a lesson to see where it came from.</p>
            </div>
          )}

          <div className="inspector-group">
            <h3>Whole curriculum</h3>
            <div className="ai-actions">
              {COURSE_ACTIONS.map((a) => (
                <button
                  key={a.label}
                  type="button"
                  className="ai-action"
                  onClick={() =>
                    queue({ label: a.label, instruction: a.instruction, scope: "Whole course" })
                  }
                >
                  <a.icon size={14} />
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          {revisions.length > 0 && (
            <div className="inspector-group">
              <h3>Queued ({revisions.length})</h3>
              <Link href={`/studio/${courseId}/sources#build`} className="btn btn-sm btn-primary btn-block">
                Review and build
              </Link>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

/** Contextual, and specific about what it would change. */
function lessonActions(l: WorkLesson) {
  const base = [
    {
      icon: MagicWandIcon,
      label: "Rewrite this for beginners",
      instruction: `Rewrite the lesson "${l.title}" assuming no prior vocabulary, defining terms on first use.`,
    },
    {
      icon: TargetIcon,
      label: "Add a worked example",
      instruction: `Add a concrete worked example to the lesson "${l.title}", drawn from the sources it maps to.`,
    },
  ];

  if (!l.hasExercise) {
    base.push({
      icon: BarbellIcon,
      label: "Turn this into an exercise",
      instruction: `Give the lesson "${l.title}" a practical exercise the learner can attempt and have graded.`,
    });
  }
  if (l.minutes > 25) {
    base.push({
      icon: ScissorsIcon,
      label: "Split this in two",
      instruction: `Split the lesson "${l.title}" into two shorter lessons; it is currently ${l.minutes} minutes.`,
    });
  }
  if (l.chars < 400) {
    base.push({
      icon: StackPlusIcon,
      label: "Expand this or drop it",
      instruction: `The lesson "${l.title}" is nearly empty. Either expand it from the available sources or remove it and fold its outcome elsewhere.`,
    });
  }
  return base;
}

const COURSE_ACTIONS = [
  {
    icon: MagicWandIcon,
    label: "Review the teaching sequence",
    instruction:
      "Check that no lesson depends on a concept introduced later, and reorder where it does.",
  },
  {
    icon: TargetIcon,
    label: "Find gaps in the coverage",
    instruction:
      "Identify outcomes the sources support but no lesson currently teaches, and add lessons for them.",
  },
  {
    icon: ScissorsIcon,
    label: "Cut the repetition",
    instruction: "Find material explained more than once and keep the strongest single treatment.",
  },
  {
    icon: ArrowsOutLineVerticalIcon,
    label: "Even out the phases",
    instruction: "Rebalance the phases so no single one is far longer than the others.",
  },
  {
    icon: BarbellIcon,
    label: "Add a practical project",
    instruction:
      "Add a final project that requires combining what the earlier phases taught, using only the supplied sources.",
  },
] as const;
