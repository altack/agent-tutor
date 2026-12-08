"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import Link from "next/link";
import type Anthropic from "@anthropic-ai/sdk";
import {
  ArrowLeftIcon,
  ChatCircleTextIcon,
  ListBulletsIcon,
  NoteIcon,
  ReadCvLogoIcon,
  SidebarSimpleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { sendTurn } from "@/lib/client/turn";
import type { TurnInput, TutorEvent } from "@/lib/tutor/events";
import type { WidgetEvent } from "@/components/arrow-island";
import type { ExerciseRun } from "@/components/exercise-panel";
import { TutorDock, type TutorCommand } from "@/components/tutor-dock";
import { ProgressRail, type RailPhase } from "@/components/progress-rail";
import { LessonPane } from "@/components/lesson-pane";
import { Workspace, type PaneId } from "@/components/workspace";
import { Cover } from "@/components/ui/cover";
import { addNote } from "@/app/actions/progress";
import { describeTurn } from "@/lib/tutor/turn-display";
import { percent } from "@/lib/format";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string | Anthropic.ContentBlockParam[];
}

export interface WidgetMount {
  key: number;
  /** The emitWidget call's tool_use_id — travels back with an answer. */
  id: string;
  title: string;
  source: Record<string, string>;
  context: Record<string, unknown>;
  /** Above the prose, or inside the exercise panel beside the editor. */
  slot: "reader" | "exercise";
  /**
   * The lesson it was written for.
   *
   * A widget used to stay pinned to the top of the reading pane no matter where
   * the learner navigated, so an explanation of lesson 3 sat above lesson 7
   * claiming to have been "built for you just now".
   */
  lessonId: number;
}

export interface SessionShellProps {
  sessionId: string;
  courseId: string;
  courseSlug: string;
  courseName: string;
  snapshotVersion: string;
  phases: RailPhase[];
  commands: TutorCommand[];
  initialMessages: ChatMessage[];
  initialWidget: Omit<WidgetMount, "key"> | null;
  initialNotes: string[];
  initialProgress: {
    currentLesson: number;
    currentPhase: number;
    completedLessons: number[];
    runningExample: string | null;
  };
}

interface State {
  messages: ChatMessage[];
  streaming: string;
  thinking: boolean;
  busy: boolean;
  activeTool: string | null;
  widget: WidgetMount | null;
  /**
   * The exercise the learner last ran, and what came back.
   *
   * Held here rather than in the pane because it arrives on the turn stream,
   * which only the shell reads. It survives the pane unmounting when the
   * learner flips to the tutor tab mid-grade.
   */
  exercise: ExerciseRun | null;
  progress: SessionShellProps["initialProgress"];
  /** What the reading pane shows. Follows the tutor unless the learner browses. */
  viewingLesson: number;
  /** True once the learner navigates by hand; after that we stop following. */
  browsing: boolean;
  error: string | null;
}

type Action =
  | { type: "send"; text: string; exerciseId?: string }
  | { type: "event"; event: TutorEvent }
  | { type: "view"; lessonId: number; manual: boolean }
  | { type: "done" }
  | { type: "fail"; message: string };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "send":
      return {
        ...state,
        busy: true,
        error: null,
        streaming: "",
        // A new run clears the old verdict immediately. Leaving the previous
        // pass on screen while the next attempt is grading reads as a result.
        exercise: action.exerciseId
          ? { exerciseId: action.exerciseId, running: true, result: null }
          : state.exercise,
        messages: [
          ...state.messages,
          { id: `local-${Date.now()}`, role: "user", content: action.text },
        ],
      };

    case "view":
      return {
        ...state,
        viewingLesson: action.lessonId,
        // Going back to the tutor's lesson rejoins it. The server assumes the
        // same (viewing === current means following) when it decides where a
        // widget goes after the tutor moves on mid-turn.
        browsing: action.manual
          ? action.lessonId !== state.progress.currentLesson
          : state.browsing,
      };

    case "event": {
      const e = action.event;
      switch (e.type) {
        case "stream":
          return { ...state, streaming: state.streaming + e.delta, thinking: false };
        case "thinking":
          return { ...state, thinking: true };
        case "tool":
          return { ...state, activeTool: e.phase === "start" ? e.name : null };
        case "widget":
          return {
            ...state,
            widget: {
              key: Date.now(),
              id: e.id,
              title: e.title,
              source: e.source,
              context: e.context,
              slot: e.slot,
              lessonId: e.lessonId,
            },
          };
        case "progress":
          return {
            ...state,
            progress: {
              ...state.progress,
              currentLesson: e.currentLesson,
              currentPhase: e.currentPhase,
            },
            // Follow the tutor only while the learner has not taken the wheel.
            viewingLesson: state.browsing ? state.viewingLesson : e.currentLesson,
          };
        case "exercise_result":
          // Keyed by the grader's own exerciseId, not by what was submitted:
          // the tutor may grade an exercise the learner did not just press Run
          // on, and the pane shows the verdict against the right one or not at
          // all.
          return {
            ...state,
            exercise: {
              exerciseId: e.exerciseId,
              running: state.exercise?.exerciseId === e.exerciseId
                ? state.exercise.running
                : false,
              result: {
                outcome: e.outcome,
                passed: e.passed,
                tests: e.tests,
                stdout: e.stdout,
                stderr: e.stderr,
                durationMs: e.durationMs,
              },
            },
          };
        case "message":
          return {
            ...state,
            streaming: "",
            thinking: false,
            messages: [
              ...state.messages,
              {
                id: `remote-${Date.now()}`,
                role: "assistant",
                content: e.content as Anthropic.ContentBlockParam[],
              },
            ],
          };
        case "refusal":
          return {
            ...state,
            streaming: "",
            error:
              "The tutor declined to answer that. Rephrase it, or ask about the lesson instead.",
          };
        case "error":
          return { ...state, error: e.message };
        default:
          return state;
      }
    }

    case "done":
      return {
        ...state,
        busy: false,
        thinking: false,
        activeTool: null,
        streaming: "",
        // The turn is over whether or not a verdict arrived. A submission that
        // never reached the grader — the sandbox offline, or a tutor that
        // answered in prose — must stop the spinner and say so, not hang.
        exercise: state.exercise ? { ...state.exercise, running: false } : null,
      };

    case "fail":
      return {
        ...state,
        busy: false,
        thinking: false,
        error: action.message,
        exercise: state.exercise ? { ...state.exercise, running: false } : null,
      };
  }
}

export function SessionShell(props: SessionShellProps) {
  const [state, dispatch] = useReducer(reducer, {
    messages: props.initialMessages,
    streaming: "",
    thinking: false,
    busy: false,
    activeTool: null,
    // key 0 is reserved for the rehydrated widget. A live emission uses a
    // timestamp, so the first one after load always differs and remounts.
    widget: props.initialWidget ? { key: 0, ...props.initialWidget } : null,
    exercise: null,
    progress: props.initialProgress,
    viewingLesson: props.initialProgress.currentLesson,
    browsing: false,
    error: null,
  });

  const [railView, setRailView] = useState<"curriculum" | "notes">("curriculum");
  const [notes, setNotes] = useState<string[]>(props.initialNotes);
  const [pane, setPane] = useState<PaneId>("reader");
  const [unread, setUnread] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  // Read when a turn starts, not captured by `run`: the learner may have moved
  // lessons since it was created, and the server stamps widgets with this.
  const viewingRef = useRef(state.viewingLesson);
  viewingRef.current = state.viewingLesson;

  // Abort any in-flight turn if the learner navigates away mid-answer, so we
  // stop paying for tokens nobody will read.
  useEffect(() => () => abortRef.current?.abort(), []);

  // On mobile the tutor is behind a tab, so a reply that lands while the
  // learner is reading needs a mark rather than silence.
  useEffect(() => {
    if (state.messages.length && pane !== "tutor") setUnread(true);
  }, [state.messages.length, pane]);

  const run = useCallback(
    async (input: TurnInput) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      dispatch({
        type: "send",
        // Derived, never passed in. The optimistic echo and the text a reload
        // recovers from Postgres are two renderings of one turn, and every
        // call site writing its own meant they said different things.
        text: describeTurn(input),
        exerciseId: input.kind === "exercise_submit" ? input.exerciseId : undefined,
      });
      try {
        for await (const event of sendTurn(props.sessionId, input, controller.signal, {
          viewingLesson: viewingRef.current,
        })) {
          dispatch({ type: "event", event });
        }
        dispatch({ type: "done" });
      } catch (err) {
        if (controller.signal.aborted) {
          dispatch({ type: "done" });
          return;
        }
        // A dropped stream loses the in-flight turn and nothing else. History
        // is in Postgres, so reloading resumes exactly where this left off.
        dispatch({
          type: "fail",
          message: "The connection dropped. Reload to pick up where this left off.",
        });
      }
    },
    [props.sessionId],
  );

  const send = useCallback(
    (text: string) => {
      setPane("tutor");
      void run({ kind: "message", text });
    },
    [run],
  );
  const command = useCallback(
    (cmd: string) => {
      setPane("tutor");
      void run({ kind: "command", command: cmd });
    },
    [run],
  );
  /**
   * Run the learner's code.
   *
   * Deliberately does NOT switch to the tutor pane the way `send` does. The
   * results table renders under the editor the learner is already looking at;
   * pulling them away from it to watch prose stream would hide the thing they
   * pressed the button for. The tutor's reply marks itself unread instead.
   */
  const submitExercise = useCallback(
    (exerciseId: string, code: string) => {
      void run({ kind: "exercise_submit", exerciseId, code });
    },
    [run],
  );
  const stop = useCallback(() => abortRef.current?.abort(), []);
  const view = useCallback((lessonId: number) => {
    dispatch({ type: "view", lessonId, manual: true });
    setPane("reader");
  }, []);

  const saveNote = useCallback(
    (lessonId: number, text: string) => {
      // Optimistic: the note is the learner's own words and the write is an
      // append, so there is nothing for the server to disagree with.
      setNotes((prev) => [...prev, `L${lessonId}: ${text}`]);
      void addNote({ courseId: props.courseId, lessonId, text }).catch(() => {
        setNotes((prev) => prev.filter((n) => n !== `L${lessonId}: ${text}`));
      });
    },
    [props.courseId],
  );

  /**
   * The last `interact` payload. Not a turn of its own — every slider drag
   * would be one — but kept so that when an answer does arrive the tutor sees
   * how the learner got there, which is the part a bare answer loses.
   */
  const workingsRef = useRef<unknown>(undefined);

  /**
   * One deferred widget turn.
   *
   * Answering inside a widget while the tutor is still streaming used to be
   * discarded on the spot, with no feedback and nothing to retry — which is
   * the worst thing that can happen to a reply the learner meant. It waits
   * here instead. The latest answer wins: two in one turn means they changed
   * their mind.
   */
  const queuedRef = useRef<TurnInput | null>(null);

  useEffect(() => {
    if (state.busy) return;
    const queued = queuedRef.current;
    if (!queued) return;
    queuedRef.current = null;
    void run(queued);
  }, [state.busy, run]);

  /**
   * The plasticity feedback loop: the tutor emits a widget, watches how the
   * learner uses it, and adapts.
   *
   * Four channels, three of which reach the tutor:
   *
   *   interact  telemetry. Cheap, frequent, kept as context for the next
   *             answer rather than spent as a turn.
   *   answer    the learner replying inside the widget instead of in the
   *             chat. Always a turn — this is the whole point of the channel.
   *   complete  the widget saying it is done.
   *   error     the island failed to boot or threw. The tutor wrote the code,
   *             so it is the only thing that can fix it, and it used to be
   *             told nothing at all.
   *
   * The title and id come from whichever island fired, not from the live one:
   * a lesson can show a widget the course shipped and a widget the tutor wrote
   * at the same time, and the tutor has to be told which was used.
   */
  const onWidgetEvent = useCallback(
    (event: WidgetEvent, widgetTitle: string, widgetId?: string) => {
      if (event.type === "interact") {
        workingsRef.current = event.data;
        return;
      }

      let input: TurnInput;

      if (event.type === "answer") {
        const payload = (event.data ?? {}) as { prompt?: unknown; answer?: unknown };
        const prompt = typeof payload.prompt === "string" ? payload.prompt : undefined;
        // `{prompt, answer}` is the shape the tool description asks for, but a
        // widget that sends the bare value is answering too — take the whole
        // payload rather than dropping it on the floor.
        const answer = "answer" in payload ? payload.answer : event.data;
        input = {
          kind: "widget_answer",
          widgetTitle,
          widgetId,
          prompt,
          answer,
          workings: workingsRef.current,
        };
        workingsRef.current = undefined;
      } else if (event.type === "complete") {
        input = { kind: "widget_interaction", widgetTitle, detail: event.data };
      } else {
        input = {
          kind: "widget_interaction",
          widgetTitle,
          detail: { widgetFailed: true, reason: event.data },
        };
      }

      if (state.busy) {
        queuedRef.current = input;
        return;
      }
      void run(input);
    },
    [run, state.busy],
  );

  const flat = useMemo(() => props.phases.flatMap((p) => p.lessons), [props.phases]);
  const total = flat.length;
  const done = state.progress.completedLessons.length;
  const viewing = flat.find((l) => l.id === state.viewingLesson);
  const pct = percent(done, total);

  return (
    <Workspace
      onPaneChange={(p) => {
        setPane(p);
        if (p === "tutor") setUnread(false);
      }}
      bar={
        <>
          <Link
            href={`/courses/${props.courseSlug}`}
            className="btn btn-quiet btn-icon btn-sm"
            aria-label="Leave the session"
            title="Leave the session"
          >
            <ArrowLeftIcon size={16} />
          </Link>

          <span className="session-course">
            <Cover seed={props.courseSlug} subject={props.courseName} shape="square" />
            <span className="session-title truncate">{props.courseName}</span>
          </span>

          <span className="session-position masthead-desktop-only" style={{ marginLeft: "var(--s4)" }}>
            <span
              className="progress"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Course progress"
            >
              <span style={{ width: `${pct}%` }} />
            </span>
            <span className="session-frac">
              {done}/{total}
            </span>
          </span>
        </>
      }
      controls={({ railOpen, tutorOpen, toggleRail, toggleTutor }) => (
        <span className="row masthead-desktop-only" style={{ gap: 2 }}>
          <button
            type="button"
            className="btn btn-quiet btn-icon btn-sm"
            aria-pressed={railOpen}
            aria-label={railOpen ? "Hide curriculum" : "Show curriculum"}
            title={railOpen ? "Hide curriculum" : "Show curriculum"}
            onClick={toggleRail}
          >
            <SidebarSimpleIcon size={16} />
          </button>
          <button
            type="button"
            className="btn btn-quiet btn-icon btn-sm"
            aria-pressed={tutorOpen}
            aria-label={tutorOpen ? "Hide tutor" : "Show tutor"}
            title={tutorOpen ? "Hide tutor" : "Show tutor"}
            onClick={toggleTutor}
          >
            <ChatCircleTextIcon size={16} />
          </button>
          <span className="nano faint mono" style={{ marginLeft: 6 }}>
            v{props.snapshotVersion}
          </span>
        </span>
      )}
      rail={
        <div className="stack-3" style={{ padding: "var(--s3) var(--s3) 0" }}>
          <div className="segmented" role="group" aria-label="Left panel view">
            <button
              type="button"
              aria-pressed={railView === "curriculum"}
              onClick={() => setRailView("curriculum")}
            >
              Curriculum
            </button>
            <button
              type="button"
              aria-pressed={railView === "notes"}
              onClick={() => setRailView("notes")}
            >
              Notes {notes.length > 0 && <span className="num">({notes.length})</span>}
            </button>
          </div>

          {railView === "curriculum" ? (
            <ProgressRail
              phases={props.phases}
              progress={state.progress}
              viewingLesson={state.viewingLesson}
              onSelect={view}
            />
          ) : (
            <NotesView notes={notes} onOpen={view} />
          )}
        </div>
      }
      reader={
        <LessonPane
          courseId={props.courseId}
          courseName={props.courseName}
          lessonId={state.viewingLesson}
          completed={state.progress.completedLessons.includes(state.viewingLesson)}
          // Only over the lesson it was written for. Elsewhere the pane shows
          // whatever that lesson ships and nothing borrowed from another.
          widget={
            state.widget && state.widget.lessonId === state.viewingLesson
              ? state.widget
              : null
          }
          exerciseRun={state.exercise}
          onWidgetEvent={onWidgetEvent}
          onNavigate={(id) => dispatch({ type: "view", lessonId: id, manual: true })}
          onAskTutor={send}
          onSubmitExercise={submitExercise}
          onNote={saveNote}
        />
      }
      tutor={
        <TutorDock
          messages={state.messages}
          streaming={state.streaming}
          thinking={state.thinking}
          busy={state.busy}
          activeTool={state.activeTool}
          error={state.error}
          commands={props.commands}
          context={{
            lessonTitle: viewing?.title ?? "",
            lessonId: state.viewingLesson,
            done,
            total,
          }}
          onSend={send}
          onCommand={command}
          onStop={stop}
        />
      }
      tabs={({ active, setActive }) => (
        <div className="session-tabs" role="tablist" aria-label="Session panels">
          {(
            [
              ["rail", "Curriculum", ListBulletsIcon],
              ["reader", "Lesson", ReadCvLogoIcon],
              ["tutor", "Tutor", ChatCircleTextIcon],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              className="session-tab"
              aria-selected={active === id}
              data-unread={id === "tutor" && unread}
              onClick={() => setActive(id)}
            >
              <Icon size={18} weight={active === id ? "fill" : "regular"} />
              {label}
              <span className="session-tab-dot" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    />
  );
}

/** Notes are stored as "L3: text", which is enough to link back to a lesson. */
function NotesView({ notes, onOpen }: { notes: string[]; onOpen: (id: number) => void }) {
  if (notes.length === 0) {
    return (
      <div className="stack-2" style={{ padding: "var(--s5) var(--s2)" }}>
        <NoteIcon size={18} style={{ color: "var(--ink-3)" }} />
        <p className="small strong">No notes yet</p>
        <p className="micro faint">
          Anything you write while reading a lesson lands here, tied to that lesson.
        </p>
      </div>
    );
  }

  return (
    <div className="notes-list" style={{ padding: "0 var(--s2)" }}>
      {notes
        .slice()
        .reverse()
        .map((n, i) => {
          const m = n.match(/^L(\d+):\s*([\s\S]*)$/);
          const lessonId = m ? Number(m[1]) : null;
          const body = m ? m[2] : n;
          return (
            <div className="note" key={`${i}-${n.slice(0, 24)}`}>
              {lessonId !== null && (
                <button
                  type="button"
                  className="note-src"
                  style={{ border: 0, background: "none", padding: 0, textAlign: "left", cursor: "pointer", color: "var(--accent)" }}
                  onClick={() => onOpen(lessonId)}
                >
                  Lesson {lessonId}
                </button>
              )}
              <p className="small dim">{body}</p>
            </div>
          );
        })}
    </div>
  );
}
