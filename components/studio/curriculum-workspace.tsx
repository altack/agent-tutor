"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowClockwiseIcon,
  ArrowRightIcon,
  ArrowsOutLineVerticalIcon,
  BarbellIcon,
  CaretDownIcon,
  CheckIcon,
  DotsSixVerticalIcon,
  FileTextIcon,
  MagicWandIcon,
  PlusIcon,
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

  const queued = new Set(revisions.map((r) => r.instruction));

  // A render helper, not a component: a component defined in here would be a
  // new type every render and remount its buttons, dropping focus on click.
  const ask = (a: { icon: React.ComponentType<{ size?: number }>; label: string; instruction: string }, scope: string) => {
    const done = queued.has(a.instruction);
    return (
      <button
        key={a.label}
        type="button"
        className="cs-ask"
        data-done={done || undefined}
        disabled={done}
        onClick={() => queue({ label: a.label, instruction: a.instruction, scope })}
      >
        <a.icon size={15} />
        <span>{a.label}</span>
        {done ? <CheckIcon size={13} weight="bold" /> : <PlusIcon size={13} weight="bold" />}
      </button>
    );
  };

  return (
    <>
      <div className="cs-intro">
        <div>
          <h2>Curriculum</h2>
          <p>
            {plural(phases.length, "part")} · {plural(totalLessons, "lesson")} · {duration(totalMinutes)}. Drag to
            reorder. v{version} stays frozen; changes become instructions for the next build.
          </p>
        </div>
        {moved.size > 0 && (
          <div className="cs-intro-actions">
            <button type="button" className="ui-btn ghost sm" onClick={() => setOrder(built)}>
              <ArrowClockwiseIcon size={14} /> Reset order
            </button>
          </div>
        )}
      </div>

      {dirty && (
        <div className="cs-queued" role="status">
          <span className="cs-queued-n">{revisions.length}</span>
          <span>
            <b>{revisions.length === 1 ? "change" : "changes"} queued for the next version</b>
            <small>Learners keep reading v{version} until you build.</small>
          </span>
          <Link href={`/studio/${courseId}/sources#build`} className="ui-btn primary sm">
            Review and build <ArrowRightIcon size={13} weight="bold" />
          </Link>
        </div>
      )}

      <div className="cs-split">
        <div className="cs-parts">
          {phases.map((phase, pi) => {
            const ids = order[phase.id] ?? [];
            const mins = ids.reduce((m, id) => m + (byId.get(id)?.minutes ?? 0), 0);
            const isOpen = open.has(phase.id);
            return (
              <section className={`cs-part tone-${PART_TONES[pi % PART_TONES.length]}`} key={phase.id} data-open={isOpen || undefined}>
                <button
                  type="button"
                  className="cs-part-head"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setOpen((prev) => {
                      const next = new Set(prev);
                      if (next.has(phase.id)) next.delete(phase.id);
                      else next.add(phase.id);
                      return next;
                    })
                  }
                >
                  <span className="cs-part-n">{pi + 1}</span>
                  <span className="cs-part-title">
                    <b>{phase.title}</b>
                    <small>
                      {plural(ids.length, "lesson")} · {duration(mins)}
                    </small>
                  </span>
                  <CaretDownIcon size={15} weight="bold" className="cs-part-caret" />
                </button>

                {isOpen && (
                  <ol className="cs-lessons">
                    {ids.map((id) => {
                      const l = byId.get(id);
                      if (!l) return null;
                      return (
                        <li
                          key={id}
                          className="cs-lesson"
                          data-selected={selected === id || undefined}
                          data-dragging={dragging === id || undefined}
                          data-drop={dropTarget?.id === id ? (dropTarget.after ? "after" : "before") : undefined}
                          onDragOver={(e) => {
                            if (dragging === null) return;
                            e.preventDefault();
                            const box = e.currentTarget.getBoundingClientRect();
                            setDropTarget({ id, after: e.clientY > box.top + box.height / 2 });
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
                            className="cs-grip"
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
                            <DotsSixVerticalIcon size={15} weight="bold" />
                          </button>
                          <button type="button" className="cs-lesson-main" onClick={() => setSelected(id)} aria-pressed={selected === id}>
                            <span className="cs-lesson-n">{l.id}</span>
                            <span className="cs-lesson-title">{l.title}</span>
                            {moved.has(id) && <span className="ui-badge warn">Moved</span>}
                            {l.chars < 400 && (
                              <WarningCircleIcon size={14} weight="fill" className="cs-lesson-warn" aria-label="Nearly empty" />
                            )}
                            {l.hasExercise && <BarbellIcon size={14} className="cs-lesson-ex" aria-label="Has an exercise" />}
                            <span className="cs-lesson-mins">{l.minutes}m</span>
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            );
          })}
        </div>

        <aside className="cs-aside">
          {lesson ? (
            <section className="cs-panel cs-inspect" aria-labelledby="cs-inspect-h">
              <p className="cs-kicker">Lesson {lesson.id}</p>
              <h3 id="cs-inspect-h">{lesson.title}</h3>
              <p className="cs-chips">
                <span className="ui-tag">{lesson.minutes} min</span>
                <span className="ui-tag">{lesson.chars.toLocaleString()} chars</span>
                {lesson.hasExercise ? (
                  <span className="ui-tag">
                    <BarbellIcon size={12} /> Exercise
                  </span>
                ) : null}
              </p>
              {lesson.chars < 400 && (
                <p className="cs-warnbox">
                  <WarningCircleIcon size={15} weight="fill" />
                  <span>Nearly empty. Usually its sources did not cover the outcome.</span>
                </p>
              )}

              {lesson.objectives.length > 0 && (
                <div className="cs-inspect-sec">
                  <h4>Outcomes</h4>
                  <ul className="cs-checks">
                    {lesson.objectives.map((o) => (
                      <li key={o}>
                        <CheckIcon size={12} weight="bold" />
                        {o}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="cs-inspect-sec">
                <h4>Written from</h4>
                {lesson.sources.length === 0 ? (
                  <p className="ui-hint">No sources were recorded for this lesson, so where it came from cannot be shown.</p>
                ) : (
                  <ul className="cs-srcs">
                    {lesson.sources.map((s) => (
                      <li key={s}>
                        <FileTextIcon size={13} />
                        <span>{sourceNames[s] ?? s}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="cs-inspect-sec">
                <h4>Ask the next build to</h4>
                <div className="cs-asks">
                  {lessonActions(lesson).map((a) => ask(a, lesson.title))}
                </div>
              </div>
            </section>
          ) : (
            <p className="cs-list-empty">Pick a lesson to see where it came from.</p>
          )}

          <section className="cs-panel muted" aria-labelledby="cs-whole-h">
            <div className="cs-panel-head">
              <h3 id="cs-whole-h">The whole course</h3>
            </div>
            <div className="cs-asks">
              {COURSE_ACTIONS.map((a) => ask(a, "Whole course"))}
            </div>
          </section>
        </aside>
      </div>
    </>
  );
}

const PART_TONES = ["lav", "sky", "mint", "peach", "butter", "rose"] as const;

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
