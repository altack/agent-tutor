"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import type Anthropic from "@anthropic-ai/sdk";
import { sendTurn } from "@/lib/client/turn";
import type { TurnInput, TutorEvent } from "@/lib/tutor/events";
import type { WidgetEvent } from "@/components/arrow-island";
import { ChatPanel } from "@/components/chat-panel";
import { ProgressRail, type RailPhase } from "@/components/progress-rail";
import { LessonPane } from "@/components/lesson-pane";
import { Workspace } from "@/components/workspace";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string | Anthropic.ContentBlockParam[];
}

export interface WidgetMount {
  key: number;
  title: string;
  source: Record<string, string>;
  context: Record<string, unknown>;
}

export interface SessionShellProps {
  sessionId: string;
  courseId: string;
  courseName: string;
  snapshotVersion: string;
  phases: RailPhase[];
  commands: string[];
  initialMessages: ChatMessage[];
  initialWidget: Omit<WidgetMount, "key"> | null;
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
  progress: SessionShellProps["initialProgress"];
  /** What the reading pane shows. Follows the tutor unless the learner browses. */
  viewingLesson: number;
  /** True once the learner navigates by hand — after that we stop following. */
  browsing: boolean;
  error: string | null;
}

type Action =
  | { type: "send"; text: string }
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
        messages: [
          ...state.messages,
          { id: `local-${Date.now()}`, role: "user", content: action.text },
        ],
      };

    case "view":
      return {
        ...state,
        viewingLesson: action.lessonId,
        browsing: action.manual ? true : state.browsing,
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
              title: e.title,
              source: e.source,
              context: e.context,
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
            // Follow the tutor only while the learner hasn't taken the wheel.
            viewingLesson: state.browsing ? state.viewingLesson : e.currentLesson,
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
              "The tutor declined to answer that. Rephrase, or ask about the lesson instead.",
          };
        case "error":
          return { ...state, error: e.message };
        default:
          return state;
      }
    }

    case "done":
      return { ...state, busy: false, thinking: false, activeTool: null, streaming: "" };

    case "fail":
      return { ...state, busy: false, thinking: false, error: action.message };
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
    progress: props.initialProgress,
    viewingLesson: props.initialProgress.currentLesson,
    browsing: false,
    error: null,
  });

  const abortRef = useRef<AbortController | null>(null);

  // Abort any in-flight turn if the learner navigates away mid-answer, so we
  // stop paying for tokens nobody will read.
  useEffect(() => () => abortRef.current?.abort(), []);

  const run = useCallback(
    async (input: TurnInput, echo: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      dispatch({ type: "send", text: echo });
      try {
        for await (const event of sendTurn(props.sessionId, input, controller.signal)) {
          dispatch({ type: "event", event });
        }
        dispatch({ type: "done" });
      } catch (err) {
        if (controller.signal.aborted) {
          dispatch({ type: "done" });
          return;
        }
        // A dropped stream loses the in-flight turn and nothing else — history
        // is in Postgres. Reloading resumes exactly where this left off.
        dispatch({ type: "fail", message: `Connection lost: ${String(err)}` });
      }
    },
    [props.sessionId],
  );

  const send = useCallback((text: string) => run({ kind: "message", text }, text), [run]);
  const command = useCallback(
    (cmd: string) => run({ kind: "command", command: cmd }, `/${cmd}`),
    [run],
  );
  const stop = useCallback(() => abortRef.current?.abort(), []);
  const view = useCallback(
    (lessonId: number) => dispatch({ type: "view", lessonId, manual: true }),
    [],
  );

  /**
   * The plasticity feedback loop: the tutor emits a widget, watches how the
   * learner uses it, and adapts. Sent as `widget_interaction`, not as prose —
   * a widget must not be able to speak as the learner.
   */
  const onWidgetEvent = useCallback(
    (event: WidgetEvent) => {
      if (state.busy) return;
      // Every slider drag is noise and tokens. Only completion reaches the
      // tutor by default; the right threshold is per widget type and this is
      // the one place to tune it.
      if (event.type !== "complete") return;
      void run(
        {
          kind: "widget_interaction",
          widgetTitle: state.widget?.title ?? "widget",
          detail: event.data,
        },
        `[used the "${state.widget?.title ?? "widget"}" widget]`,
      );
    },
    [run, state.busy, state.widget],
  );

  return (
    <Workspace
      rail={
        <ProgressRail
          courseName={props.courseName}
          snapshotVersion={props.snapshotVersion}
          phases={props.phases}
          progress={state.progress}
          viewingLesson={state.viewingLesson}
          onSelect={view}
        />
      }
      center={
        <LessonPane
          courseId={props.courseId}
          courseName={props.courseName}
          lessonId={state.viewingLesson}
          widget={state.widget}
          onWidgetEvent={onWidgetEvent}
          onNavigate={view}
          onAskTutor={send}
        />
      }
      chat={
        <ChatPanel
          messages={state.messages}
          streaming={state.streaming}
          thinking={state.thinking}
          busy={state.busy}
          activeTool={state.activeTool}
          error={state.error}
          commands={props.commands}
          onSend={send}
          onCommand={command}
          onStop={stop}
        />
      }
    />
  );
}
