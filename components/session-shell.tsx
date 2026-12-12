"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import Link from "next/link";
import type Anthropic from "@anthropic-ai/sdk";
import {
  ArrowLeftIcon,
  ChatCircleTextIcon,
  CornersInIcon,
  CornersOutIcon,
  SidebarSimpleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { TurnError, sendTurn } from "@/lib/client/turn";
import { UpdateNotice } from "@/components/player/update-notice";
import type { UpdateNotice as UpdateNoticeData } from "@/lib/course/updates";
import type { TurnInput, TutorEvent } from "@/lib/tutor/events";
import type { WidgetEvent } from "@/components/arrow-island";
import type { ExerciseRun } from "@/components/player/exercise-card";
import { PlayerLayout, type PlayerHandle } from "@/components/player/player-layout";
import { Outline, type OutlinePhase } from "@/components/player/outline";
import { LessonView } from "@/components/player/lesson-view";
import { TutorPanel, type TutorCommand } from "@/components/player/tutor-panel";
import { Shortcuts } from "@/components/player/shortcuts";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { CourseGlyph } from "@/components/ui/glyph";
import { Ring } from "@/components/ui/bits";
import { courseTheme } from "@/lib/ui/course-theme";
import { addNote, deleteNote } from "@/app/actions/progress";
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

/** A snippet the tutor ran, and what it printed: shown in the chat. */
export interface RunView {
  code: string;
  outcome: string;
  stdout: string;
  stderr: string;
  durationMs: number;
}

/**
 * Pair each runCode call in a reloaded transcript with its tool result.
 *
 * Live runs arrive as their own event; history only has the tool_result the
 * model read, which carries the same fields as JSON.
 */
function runsFromTranscript(messages: ChatMessage[]): Record<string, RunView> {
  const code = new Map<string, string>();
  for (const m of messages) {
    if (m.role !== "assistant" || typeof m.content === "string") continue;
    for (const b of m.content) {
      if (b.type === "tool_use" && b.name === "runCode") {
        code.set(b.id, String((b.input as { code?: unknown })?.code ?? ""));
      }
    }
  }
  const runs: Record<string, RunView> = {};
  for (const m of messages) {
    if (m.role !== "user" || typeof m.content === "string") continue;
    for (const b of m.content) {
      if (b.type !== "tool_result" || !code.has(b.tool_use_id)) continue;
      const raw = typeof b.content === "string" ? b.content : "";
      try {
        const r = JSON.parse(raw) as Partial<RunView>;
        runs[b.tool_use_id] = {
          code: code.get(b.tool_use_id) ?? "",
          outcome: String(r.outcome ?? "unknown"),
          stdout: String(r.stdout ?? ""),
          stderr: String(r.stderr ?? ""),
          durationMs: Number(r.durationMs ?? 0),
        };
      } catch {
        // Not JSON: the sandbox refused or failed. Show what the model saw.
        runs[b.tool_use_id] = { code: code.get(b.tool_use_id) ?? "", outcome: "error", stdout: "", stderr: raw, durationMs: 0 };
      }
    }
  }
  return runs;
}

export interface SessionShellProps {
  sessionId: string;
  courseId: string;
  courseSlug: string;
  courseName: string;
  /** Feeds the course's colourway, so the player matches its card. */
  courseTags: string[];
  /** Pane sizes from the layout cookie, if the learner has arranged them. */
  initialLayout?: Record<string, number>;
  snapshotVersion: string;
  /** What changed since the version the learner was moved from; shown once. */
  update?: UpdateNoticeData | null;
  phases: OutlinePhase[];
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
  /** Code the tutor ran, by runCode tool_use id. */
  runs: Record<string, RunView>;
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
  /**
   * A passage to bring into view: from the tutor (showPassage, on the lesson
   * on screen) or from the learner following one of its cards. `key` makes the
   * same passage pointed at twice scroll twice.
   */
  point: PassagePoint | null;
  error: string | null;
}

export interface PassagePoint {
  key: number;
  lessonId: number;
  quote: string | null;
}

type Action =
  | { type: "send"; text: string; exerciseId?: string }
  | { type: "event"; event: TutorEvent }
  | { type: "view"; lessonId: number; manual: boolean }
  /** The learner chose to follow a passage card: open that lesson there. */
  | { type: "point"; lessonId: number; quote: string | null }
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

    case "point":
      return {
        ...state,
        viewingLesson: action.lessonId,
        browsing: action.lessonId !== state.progress.currentLesson,
        point: { key: Date.now(), lessonId: action.lessonId, quote: action.quote },
      };

    case "event": {
      const e = action.event;
      switch (e.type) {
        case "point":
          // Only ever the lesson on screen (the server checks); the pane
          // ignores it if the learner has moved on since.
          return { ...state, point: { key: Date.now(), lessonId: e.lessonId, quote: e.quote } };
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
        case "run":
          return {
            ...state,
            runs: {
              ...state.runs,
              [e.id]: {
                code: e.code,
                outcome: e.outcome,
                stdout: e.stdout,
                stderr: e.stderr,
                durationMs: e.durationMs,
              },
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
              "The tutor won't answer that one. Try rephrasing, or ask about the lesson.",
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

/** A turn the shell started on its own because a widget failed to run. */
function isFailureReport(input: TurnInput): boolean {
  return (
    input.kind === "widget_interaction" &&
    !!(input.detail as { widgetFailed?: unknown } | undefined)?.widgetFailed
  );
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
    runs: runsFromTranscript(props.initialMessages),
    exercise: null,
    progress: props.initialProgress,
    viewingLesson: props.initialProgress.currentLesson,
    browsing: false,
    point: null,
    error: null,
  });

  const [notes, setNotes] = useState<string[]>(props.initialNotes);
  const player = useRef<PlayerHandle>(null);
  // Bumped to ask the lesson pane to bring the tutor's widget into view.
  const [focusWidget, setFocusWidget] = useState(0);

  const abortRef = useRef<AbortController | null>(null);

  /** Automatic widget-failure turns since the learner last acted. */

  const failureReportsRef = useRef(0);
  // Read when a turn starts, not captured by `run`: the learner may have moved
  // lessons since it was created, and the server stamps widgets with this.
  const viewingRef = useRef(state.viewingLesson);
  viewingRef.current = state.viewingLesson;

  // Abort any in-flight turn if the learner navigates away mid-answer, so we
  // stop paying for tokens nobody will read.
  useEffect(() => () => abortRef.current?.abort(), []);

  const run = useCallback(
    async (input: TurnInput) => {
      // Anything but an automatic failure report is the learner acting, which
      // earns the tutor one more report (see onWidgetEvent).
      if (!isFailureReport(input)) failureReportsRef.current = 0;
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
          message:
            err instanceof TurnError && err.status === 409
              ? "This course has a newer version, opened in another tab. Reload to continue there."
              : "Connection lost. Reload to pick up where you left off.",
        });
      }
    },
    [props.sessionId],
  );

  const send = useCallback(
    (text: string) => {
      player.current?.reveal("tutor");
      void run({ kind: "message", text });
    },
    [run],
  );
  const command = useCallback(
    (cmd: string) => {
      player.current?.reveal("tutor");
      void run({ kind: "command", command: cmd });
    },
    [run],
  );
  /**
   * Run the learner's code.
   *
   * Deliberately does NOT reveal the tutor the way `send` does. The results
   * render under the editor the learner is already looking at; pulling them
   * away to watch prose stream would hide the thing they pressed the button
   * for. The tutor's reply marks itself unread instead.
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
    player.current?.reveal("lesson");
  }, []);
  /** A passage card in the chat, followed: the click is the learner's yes. */
  const showPassage = useCallback((lessonId: number, quote: string | null) => {
    dispatch({ type: "point", lessonId, quote });
    player.current?.reveal("lesson");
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

  const dropNote = useCallback(
    (index: number) => {
      const before = notes;
      const note = before[index];
      if (note === undefined) return;
      setNotes(before.filter((_, i) => i !== index));
      // The server's list wins: the tutor may have added one meanwhile.
      deleteNote({ courseId: props.courseId, note }).then(setNotes, () => setNotes(before));
    },
    [notes, props.courseId],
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
  const restored = state.widget?.key === 0;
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
        // One automatic report per learner action. A failure the tutor cannot
        // fix (a broken page, a sandbox that will not boot) otherwise loops:
        // report, rebuild, fail, report, each a billed turn, until the learner
        // leaves. The card still shows the failure; the learner can ask.
        if (failureReportsRef.current >= 1) return;
        // The widget restored on load was built and shown in an earlier visit;
        // failing now is the page, not the tutor's code, and the learner has
        // done nothing yet. The card says it failed; they can ask.
        if (restored) return;
        failureReportsRef.current += 1;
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
    [run, state.busy, restored],
  );

  const flat = useMemo(() => props.phases.flatMap((p) => p.lessons), [props.phases]);
  const titles = useMemo(() => new Map(flat.map((l) => [l.id, l.title])), [flat]);
  const theme = useMemo(
    () => courseTheme(props.courseId, [props.courseName, ...props.courseTags]),
    [props.courseId, props.courseName, props.courseTags],
  );
  const total = flat.length;
  const done = state.progress.completedLessons.length;
  const index = flat.findIndex((l) => l.id === state.viewingLesson);
  const viewing = flat[index];
  const pct = percent(done, total);

  /**
   * "Show" on a widget card in the chat: open the lesson it lives over and
   * scroll to it. Only the live widget can be shown; an older one was replaced.
   */
  const showWidget = useCallback(
    (id: string) => {
      const w = state.widget;
      if (!w || w.id !== id) return;
      if (state.viewingLesson !== w.lessonId) dispatch({ type: "view", lessonId: w.lessonId, manual: true });
      player.current?.reveal("lesson");
      setFocusWidget((n) => n + 1);
    },
    [state.widget, state.viewingLesson],
  );

  const step = useCallback(
    (by: 1 | -1) => {
      const next = flat[index + by];
      if (next) dispatch({ type: "view", lessonId: next.id, manual: true });
    },
    [flat, index],
  );

  return (
    <>
    <PlayerLayout
      ref={player}
      className={`tone-${theme.tone}`}
      initialLayout={props.initialLayout}
      tutorActivity={state.messages.length}
      onPrev={() => step(-1)}
      onNext={() => step(1)}
      bar={(c) => (
        <>
          <Link href="/dashboard" className="ui-icon-btn plain" aria-label="Back to home" title="Back to home">
            <ArrowLeftIcon size={18} />
          </Link>
          <span className="play-course">
            <CourseGlyph glyph={theme.glyph} size="sm" className="play-course-glyph" />
            <span className="play-course-text">
              <strong>{props.courseName}</strong>
              <span>
                {viewing ? `Lesson ${viewing.id} of ${total}` : `${total} lessons`}
                <span className="play-desktop"> · v{props.snapshotVersion}</span>
              </span>
            </span>
          </span>
          <span className="play-grow" />
          <span className="play-bar-progress" title={`${done} of ${total} lessons done`}>
            <Ring value={total ? done / total : 0} size={30} stroke={3.5} />
            <span>
              <b>{pct}%</b>
              <span className="play-desktop"> complete</span>
            </span>
          </span>
          <span className="play-bar-tools play-desktop">
            <button
              type="button"
              className="ui-icon-btn plain sm"
              aria-pressed={!c.outlineCollapsed}
              aria-label={c.outlineCollapsed ? "Show lessons" : "Hide lessons"}
              title="Lessons  ["
              onClick={c.toggleOutline}
            >
              <SidebarSimpleIcon size={17} />
            </button>
            <button
              type="button"
              className="ui-icon-btn plain sm play-bar-tutor"
              aria-pressed={!c.tutorCollapsed}
              aria-label={c.tutorCollapsed ? "Show tutor" : "Hide tutor"}
              title="Tutor  ]"
              data-unread={c.unread || undefined}
              onClick={c.toggleTutor}
            >
              <ChatCircleTextIcon size={17} />
            </button>
            <button
              type="button"
              className="ui-icon-btn plain sm"
              aria-pressed={c.focus}
              aria-label={c.focus ? "Exit focus mode" : "Focus on the lesson"}
              title={"Focus  \\"}
              onClick={c.toggleFocus}
            >
              {c.focus ? <CornersOutIcon size={17} /> : <CornersInIcon size={17} />}
            </button>
            <Shortcuts />
            <ThemeToggle />
          </span>
        </>
      )}
      outline={(c) => (
        <Outline
          phases={props.phases}
          completed={state.progress.completedLessons}
          teaching={state.progress.currentLesson}
          viewing={state.viewingLesson}
          runningExample={state.progress.runningExample}
          notes={notes}
          onDeleteNote={dropNote}
          shape={theme.shape}
          collapsed={c.outlineCollapsed}
          onSelect={view}
          onToggle={c.toggleOutline}
        />
      )}
      lesson={
        <LessonView
          courseId={props.courseId}
          courseName={props.courseName}
          lessonId={state.viewingLesson}
          position={{ index: index + 1, total }}
          completed={state.progress.completedLessons.includes(state.viewingLesson)}
          teaching={state.progress.currentLesson === state.viewingLesson}
          tutorStarted={state.messages.some((m) => m.role === "assistant")}
          point={state.point}
          shape={theme.shape}
          titleOf={(id) => titles.get(id)}
          // Only over the lesson it was written for. Elsewhere the pane shows
          // whatever that lesson ships and nothing borrowed from another.
          widget={state.widget && state.widget.lessonId === state.viewingLesson ? state.widget : null}
          exerciseRun={state.exercise}
          focusWidget={focusWidget}
          onWidgetEvent={onWidgetEvent}
          onNavigate={(id) => dispatch({ type: "view", lessonId: id, manual: true })}
          onAskTutor={send}
          onSubmitExercise={submitExercise}
          onNote={saveNote}
        />
      }
      tutor={(c) => (
        <TutorPanel
          messages={state.messages}
          streaming={state.streaming}
          thinking={state.thinking}
          busy={state.busy}
          activeTool={state.activeTool}
          error={state.error}
          runs={state.runs}
          liveWidget={state.widget ? { id: state.widget.id, slot: state.widget.slot } : null}
          onShowWidget={showWidget}
          viewingLesson={state.viewingLesson}
          titleOf={(id) => titles.get(id)}
          onShowPassage={showPassage}
          commands={props.commands}
          context={{ lessonTitle: viewing?.title ?? "", lessonId: state.viewingLesson, done, total }}
          collapsed={c.tutorCollapsed}
          unread={c.unread}
          onToggle={c.toggleTutor}
          onSend={send}
          onCommand={command}
          onStop={stop}
        />
      )}
    />
    {props.update && <UpdateNotice sessionId={props.sessionId} notice={props.update} />}
    </>
  );
}
