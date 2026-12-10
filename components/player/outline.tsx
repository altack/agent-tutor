"use client";

import { useState } from "react";
import {
  CheckIcon,
  CodeIcon,
  NoteIcon,
  SidebarSimpleIcon,
  ChalkboardTeacherIcon,
  TrashIcon,
} from "@phosphor-icons/react/dist/ssr";
import { CourseArt } from "@/components/ui/course-art";
import { Progress, Ring } from "@/components/ui/bits";
import type { Shape } from "@/lib/ui/course-theme";

export interface OutlineLesson {
  id: number;
  title: string;
  minutes?: number;
  exercise?: boolean;
}

export interface OutlinePhase {
  id: string;
  title: string;
  lessons: OutlineLesson[];
}

export interface OutlineProps {
  phases: OutlinePhase[];
  completed: number[];
  /** The lesson the tutor is teaching. */
  teaching: number;
  /** The lesson on screen. Not necessarily the one being taught. */
  viewing: number;
  runningExample: string | null;
  notes: string[];
  /** Deletes the note at this index of `notes`. */
  onDeleteNote?: (index: number) => void;
  shape: Shape;
  collapsed: boolean;
  onSelect: (lessonId: number) => void;
  onToggle: () => void;
}

/**
 * The curriculum, and the learner's notes beside it.
 *
 * Two positions are marked because they are two different things: the lesson
 * on screen, and the lesson the tutor is teaching. Clicking changes what you
 * read; progress stays the tutor's to write.
 */
export function Outline(props: OutlineProps) {
  const [view, setView] = useState<"lessons" | "notes">("lessons");
  const total = props.phases.reduce((n, p) => n + p.lessons.length, 0);
  const done = props.completed.length;

  if (props.collapsed) return <MiniOutline {...props} total={total} done={done} />;

  const completed = new Set(props.completed);

  return (
    <nav className="play-outline" aria-label="Curriculum">
      <div className="play-pane-head">
        <div className="ui-segmented play-outline-switch" role="group" aria-label="Show">
          <button type="button" aria-pressed={view === "lessons"} onClick={() => setView("lessons")}>
            Lessons
          </button>
          <button type="button" aria-pressed={view === "notes"} onClick={() => setView("notes")}>
            Notes{props.notes.length > 0 && <span className="play-count">{props.notes.length}</span>}
          </button>
        </div>
        <button
          type="button"
          className="ui-icon-btn plain sm play-desktop"
          onClick={props.onToggle}
          aria-label="Hide lessons"
          title="Hide lessons  ["
        >
          <SidebarSimpleIcon size={17} />
        </button>
      </div>

      <div className="play-scroll play-outline-scroll">
        {view === "lessons" ? (
          <>
            <div className="play-progress-card">
              <CourseArt shape={props.shape} className="play-progress-art" />
              <span className="ui-kicker">Your progress</span>
              <strong className="play-progress-num">
                {done}
                <span> of {total} lessons</span>
              </strong>
              <Progress value={total ? done / total : 0} label="Course progress" />
              {props.runningExample && (
                <p className="play-progress-note">Running example: {props.runningExample}</p>
              )}
            </div>

            {props.phases.map((phase, pi) => {
              const phaseDone = phase.lessons.filter((l) => completed.has(l.id)).length;
              return (
                <section className="play-phase" key={phase.id}>
                  <header className="play-phase-head">
                    <span className="play-phase-n">Phase {pi + 1}</span>
                    <span className="play-phase-title">{phase.title}</span>
                    <span className="play-phase-count">
                      {phaseDone}/{phase.lessons.length}
                    </span>
                  </header>
                  <ol className="play-lessons">
                    {phase.lessons.map((l) => {
                      const isDone = completed.has(l.id);
                      const isViewing = l.id === props.viewing;
                      const isTeaching = l.id === props.teaching;
                      return (
                        <li key={l.id}>
                          <button
                            type="button"
                            className="play-lesson"
                            data-done={isDone || undefined}
                            data-viewing={isViewing || undefined}
                            aria-current={isViewing ? "true" : undefined}
                            onClick={() => props.onSelect(l.id)}
                          >
                            <span className="play-lesson-mark" aria-hidden="true">
                              {isDone ? <CheckIcon size={11} weight="bold" /> : l.id}
                            </span>
                            <span className="play-lesson-text">
                              <span className="play-lesson-title">
                                {l.title}
                                {isDone && <span className="sr-only"> (completed)</span>}
                              </span>
                              <span className="play-lesson-meta">
                                {l.minutes ? `${l.minutes} min` : null}
                                {l.exercise && (
                                  <>
                                    {l.minutes ? " · " : null}
                                    <CodeIcon size={11} weight="bold" /> Exercise
                                  </>
                                )}
                              </span>
                            </span>
                            {isTeaching && (
                              <span className="play-lesson-tutor" title="The tutor is teaching this lesson">
                                <ChalkboardTeacherIcon size={12} weight="fill" />
                                Tutor
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              );
            })}
          </>
        ) : (
          <NotesList notes={props.notes} phases={props.phases} onOpen={props.onSelect} onDelete={props.onDeleteNote} />
        )}
      </div>
    </nav>
  );
}

/** The folded strip: progress, then one mark per lesson. */
function MiniOutline(props: OutlineProps & { total: number; done: number }) {
  const completed = new Set(props.completed);
  return (
    <nav className="play-mini" aria-label="Curriculum">
      <button
        type="button"
        className="ui-icon-btn plain sm"
        onClick={props.onToggle}
        aria-label="Show lessons"
        title="Show lessons  ["
      >
        <SidebarSimpleIcon size={17} />
      </button>
      <span className="play-mini-ring" title={`${props.done} of ${props.total} lessons`}>
        <Ring value={props.total ? props.done / props.total : 0} size={34} stroke={3.5} />
        <span>{props.total ? Math.round((props.done / props.total) * 100) : 0}</span>
      </span>
      <ol className="play-mini-list play-scroll">
        {props.phases.flatMap((p) => p.lessons).map((l) => (
          <li key={l.id}>
            <button
              type="button"
              className="play-mini-dot"
              data-done={completed.has(l.id) || undefined}
              data-viewing={l.id === props.viewing || undefined}
              data-teaching={l.id === props.teaching || undefined}
              aria-current={l.id === props.viewing ? "true" : undefined}
              aria-label={`Lesson ${l.id}: ${l.title}`}
              title={`${l.id}. ${l.title}`}
              onClick={() => props.onSelect(l.id)}
            >
              {completed.has(l.id) ? <CheckIcon size={10} weight="bold" /> : l.id}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Notes are stored as "L3: text", which is enough to link back to a lesson. */
function NotesList({
  notes,
  phases,
  onOpen,
  onDelete,
}: {
  notes: string[];
  phases: OutlinePhase[];
  onOpen: (id: number) => void;
  onDelete?: (index: number) => void;
}) {
  // Deleting asks once, in place: there is no undo.
  const [asking, setAsking] = useState<number | null>(null);

  if (notes.length === 0) {
    return (
      <div className="play-notes-empty">
        <span className="ui-chip-icon tone-butter">
          <NoteIcon size={18} weight="fill" />
        </span>
        <strong>No notes yet</strong>
        <p>Highlight a sentence in a lesson to save it, or write one from the lesson toolbar. Each note links back to its lesson.</p>
      </div>
    );
  }

  const titles = new Map(phases.flatMap((p) => p.lessons).map((l) => [l.id, l.title]));

  return (
    <ul className="play-notes">
      {notes
        .map((n, i) => ({ n, i }))
        .reverse()
        .map(({ n, i }) => {
          const m = n.match(/^L(\d+):\s*([\s\S]*)$/);
          const lessonId = m ? Number(m[1]) : null;
          const body = m ? m[2] : n;
          return (
            <li className="play-note" key={`${i}-${n.slice(0, 24)}`}>
              {lessonId !== null && (
                <button type="button" className="play-note-src" onClick={() => onOpen(lessonId)}>
                  Lesson {lessonId}
                  {titles.get(lessonId) ? ` · ${titles.get(lessonId)}` : ""}
                </button>
              )}
              {onDelete && asking !== i && (
                <button
                  type="button"
                  className="play-note-del"
                  aria-label="Delete this note"
                  title="Delete this note"
                  onClick={() => setAsking(i)}
                >
                  <TrashIcon size={14} />
                </button>
              )}
              <p>{body}</p>
              {onDelete && asking === i && (
                <div className="play-note-ask" role="group" aria-label="Delete this note?">
                  <span>Delete this note?</span>
                  <button
                    type="button"
                    className="ui-btn sm danger"
                    autoFocus
                    onClick={() => {
                      setAsking(null);
                      onDelete(i);
                    }}
                  >
                    Delete
                  </button>
                  <button type="button" className="ui-btn ghost sm" onClick={() => setAsking(null)}>
                    Keep
                  </button>
                </div>
              )}
            </li>
          );
        })}
    </ul>
  );
}
