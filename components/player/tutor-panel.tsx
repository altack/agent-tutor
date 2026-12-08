"use client";

import { useEffect, useRef, useState } from "react";
import type Anthropic from "@anthropic-ai/sdk";
import {
  ArrowUpIcon,
  ArrowRightIcon,
  BookOpenTextIcon,
  CaretRightIcon,
  ChatCircleTextIcon,
  CheckCircleIcon,
  LightbulbIcon,
  TerminalWindowIcon,
  XCircleIcon,
  ListChecksIcon,
  SidebarSimpleIcon,
  SparkleIcon,
  StopIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { Markdown } from "@/components/markdown";
import { describeTranscript } from "@/lib/tutor/turn-display";
import type { ChatMessage, RunView } from "@/components/session-shell";

export interface TutorCommand {
  name: string;
  description: string;
}

export interface TutorPanelProps {
  messages: ChatMessage[];
  streaming: string;
  thinking: boolean;
  busy: boolean;
  activeTool: string | null;
  error: string | null;
  /** Code the tutor ran, by tool_use id, so the chat can show the output. */
  runs: Record<string, RunView>;
  /** The widget on screen now. A card for any other one says it was replaced. */
  liveWidget: { id: string; slot: "reader" | "exercise" } | null;
  onShowWidget: (id: string) => void;
  commands: TutorCommand[];
  /** What the tutor can see right now, shown so it is not a mystery. */
  context: { lessonTitle: string; lessonId: number; done: number; total: number };
  collapsed: boolean;
  unread: boolean;
  onToggle: () => void;
  onSend: (text: string) => void;
  onCommand: (command: string) => void;
  onStop: () => void;
}

/** Tool names are the model's; the learner gets what the tutor is doing. */
const TOOL_COPY: Record<string, string> = {
  readLesson: "Reading the lesson",
  readReference: "Checking the course material",
  emitWidget: "Building something for you to try",
  evaluateExercise: "Running your tests",
  runCode: "Running code",
  updateProgress: "Updating your progress",
};

function toolCopy(name: string): string {
  return TOOL_COPY[name] ?? name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
}

/** Content blocks to displayable text. Used for the learner's own turns. */
function renderContent(content: ChatMessage["content"]): string {
  if (typeof content === "string") return content;
  return content
    .map((block) => (block.type === "text" ? block.text : ""))
    .filter(Boolean)
    .join("\n\n");
}

type Part =
  | { kind: "text"; text: string }
  | { kind: "run"; id: string; code: string }
  | { kind: "widget"; id: string; title: string };

/**
 * An assistant turn, in order. Text, plus the two tool calls the learner has
 * to see to follow it: a snippet the tutor ran ("here is the actual run:")
 * and a widget it built ("pick one in the pane"). Without them both sentences
 * point at nothing. Other tools stay invisible: the live chip covered them.
 */
function partsOf(content: ChatMessage["content"]): Part[] {
  if (typeof content === "string") return content ? [{ kind: "text", text: content }] : [];
  const parts: Part[] = [];
  for (const b of content) {
    if (b.type === "text" && b.text.trim()) {
      const last = parts.at(-1);
      if (last?.kind === "text") last.text += `\n\n${b.text}`;
      else parts.push({ kind: "text", text: b.text });
    } else if (b.type === "tool_use" && b.name === "runCode") {
      parts.push({ kind: "run", id: b.id, code: String((b.input as { code?: unknown })?.code ?? "") });
    } else if (b.type === "tool_use" && b.name === "emitWidget") {
      parts.push({ kind: "widget", id: b.id, title: String((b.input as { title?: unknown })?.title ?? "Something to try") });
    }
  }
  return parts;
}

/**
 * Long answers fold. The whole answer is always there; it just stops being the
 * only thing on screen, so the question that prompted it stays in view.
 */
const LONG_TURN_CHARS = 1400;

function UserTurn({ body }: { body: string }) {
  return (
    <div className="play-msg user">
      <div className="play-bubble">
        <Markdown>{body}</Markdown>
      </div>
    </div>
  );
}

function AssistantTurn({
  parts,
  runs,
  busy,
  liveWidget,
  onShowWidget,
  continued,
}: {
  /** Follows another assistant message in the same answer: no second avatar. */
  continued: boolean;
  parts: Part[];
  runs: Record<string, RunView>;
  busy: boolean;
  liveWidget: TutorPanelProps["liveWidget"];
  onShowWidget: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const chars = parts.reduce((n, p) => n + (p.kind === "text" ? p.text.length : 0), 0);
  const long = chars > LONG_TURN_CHARS;

  return (
    <div className="play-msg assistant" data-continued={continued || undefined}>
      <TutorAvatar />
      <div className="play-msg-body">
        <div className="play-msg-text" data-clamped={long && !expanded ? "" : undefined}>
          {parts.map((p, i) =>
            p.kind === "text" ? (
              <Markdown key={i}>{p.text}</Markdown>
            ) : p.kind === "run" ? (
              <RunCard key={p.id} code={p.code} run={runs[p.id]} pending={busy} />
            ) : (
              <WidgetCard
                key={p.id}
                title={p.title}
                live={liveWidget?.id === p.id ? liveWidget.slot : null}
                onShow={() => onShowWidget(p.id)}
              />
            ),
          )}
        </div>
        {long && (
          <button
            type="button"
            className="play-msg-more"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            {expanded ? "Show less" : "Show the whole answer"}
          </button>
        )}
      </div>
    </div>
  );
}

/** A snippet the tutor ran: the output first, the code a click away. */
function RunCard({ code, run, pending }: { code: string; run: RunView | undefined; pending: boolean }) {
  const ok = run?.outcome === "passed";
  const output = run ? [run.stdout.trimEnd(), run.stderr.trimEnd()].filter(Boolean).join("\n") : "";
  return (
    <div className="play-run" data-outcome={run ? (ok ? "ok" : "bad") : "pending"}>
      <div className="play-run-head">
        <TerminalWindowIcon size={14} weight="bold" />
        <span>Ran it</span>
        {run ? (
          <span className="play-run-state">
            {ok ? <CheckCircleIcon size={13} weight="fill" /> : <XCircleIcon size={13} weight="fill" />}
            {ok ? "Exited cleanly" : run.outcome === "timeout" ? "Timed out" : "Errored"}
            {run.durationMs ? ` · ${(run.durationMs / 1000).toFixed(1)}s` : ""}
          </span>
        ) : (
          <span className="play-run-state">
            {pending ? (
              <>
                <span className="play-spinner" aria-hidden="true" /> Running
              </>
            ) : (
              "No output recorded"
            )}
          </span>
        )}
      </div>
      {run ? <pre className="play-run-out">{output || "(no output)"}</pre> : null}
      <details className="play-run-code">
        <summary>
          <CaretRightIcon size={11} weight="bold" /> The code
        </summary>
        <pre>{code}</pre>
      </details>
    </div>
  );
}

/** A widget the tutor built. It lives in the lesson; this says where. */
function WidgetCard({
  title,
  live,
  onShow,
}: {
  title: string;
  live: "reader" | "exercise" | null;
  onShow: () => void;
}) {
  return (
    <div className="play-wcard" data-live={live ? "" : undefined}>
      <span className="play-wcard-icon" aria-hidden="true">
        <SparkleIcon size={14} weight="fill" />
      </span>
      <span className="play-wcard-text">
        <strong>{title}</strong>
        <small>
          {live === "exercise"
            ? "Built for you, beside your exercise"
            : live
              ? "Built for you, at the top of the lesson"
              : "Replaced by a newer one"}
        </small>
      </span>
      {live ? (
        <button type="button" className="ui-btn sm play-wcard-go" onClick={onShow}>
          Show <ArrowRightIcon size={12} weight="bold" />
        </button>
      ) : null}
    </div>
  );
}

function TutorAvatar({ live = false }: { live?: boolean }) {
  return (
    <span className="play-tutor-avatar" data-live={live || undefined} aria-hidden="true">
      <SparkleIcon size={14} weight="fill" />
    </span>
  );
}

const STARTERS = [
  { icon: BookOpenTextIcon, text: "Start me on the first thing I actually need" },
  { icon: LightbulbIcon, text: "Show me this with a worked example" },
  { icon: ListChecksIcon, text: "Quiz me on what I've read so far" },
];

/**
 * The tutor.
 *
 * The context line above the log is what keeps it a tutor rather than a chat
 * box: it states what the tutor can actually see right now, so its answers do
 * not read as a general-purpose assistant guessing.
 */
export function TutorPanel(props: TutorPanelProps) {
  const [draft, setDraft] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const pinned = useRef(true);

  // Follow the tail only while the reader is already at the bottom.
  useEffect(() => {
    const el = logRef.current;
    if (!el || !pinned.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [props.messages.length, props.streaming, props.activeTool, props.thinking, props.collapsed]);

  const onScroll = () => {
    const el = logRef.current;
    if (!el) return;
    pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  // Grow with the draft instead of scrolling a two-line box.
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draft]);

  const submit = () => {
    const text = draft.trim();
    if (!text || props.busy) return;
    setDraft("");
    pinned.current = true;
    props.onSend(text);
  };

  if (props.collapsed) {
    return (
      <div className="play-mini">
        <button
          type="button"
          className="ui-icon-btn plain sm"
          onClick={props.onToggle}
          aria-label="Open the tutor"
          title="Open the tutor  ]"
        >
          <SidebarSimpleIcon size={17} style={{ transform: "scaleX(-1)" }} />
        </button>
        <button
          type="button"
          className="play-mini-tutor"
          onClick={props.onToggle}
          aria-label={props.unread ? "Open the tutor: new answer" : "Open the tutor"}
          data-unread={props.unread || undefined}
        >
          <TutorAvatar live={props.busy} />
        </button>
        <span className="play-mini-vertical">{props.busy ? "Tutor is answering" : "Tutor"}</span>
      </div>
    );
  }

  const status = props.busy
    ? props.activeTool
      ? toolCopy(props.activeTool)
      : props.streaming
        ? "Writing"
        : "Thinking"
    : "Ready when you are";

  const empty = props.messages.length === 0 && !props.streaming && !props.busy;

  return (
    <div className="play-tutor">
      <div className="play-pane-head">
        <TutorAvatar live={props.busy} />
        <span className="play-tutor-id">
          <strong>Tutor</strong>
          <span data-live={props.busy || undefined}>{status}</span>
        </span>
        {props.busy && (
          <button type="button" className="ui-btn sm ghost" onClick={props.onStop}>
            <StopIcon size={12} weight="fill" />
            Stop
          </button>
        )}
        <button
          type="button"
          className="ui-icon-btn plain sm play-desktop"
          onClick={props.onToggle}
          aria-label="Fold the tutor"
          title="Fold the tutor  ]"
        >
          <SidebarSimpleIcon size={17} style={{ transform: "scaleX(-1)" }} />
        </button>
      </div>

      <p className="play-tutor-context">
        <BookOpenTextIcon size={13} />
        <span>
          Sees <strong>{props.context.lessonTitle || `lesson ${props.context.lessonId}`}</strong>
        </span>
        <span className="play-tutor-context-n">
          {props.context.done}/{props.context.total} done
        </span>
      </p>

      <div className="play-log play-scroll" ref={logRef} onScroll={onScroll} aria-live="polite">
        {empty && (
          <div className="play-tutor-empty">
            <span className="play-tutor-empty-art" aria-hidden="true">
              <ChatCircleTextIcon size={22} weight="fill" />
            </span>
            <strong>Ask anything about this course</strong>
            <p>
              It has the curriculum, the lesson you are on and how far you have got. Ask it something
              specific and it will teach from there.
            </p>
            <div className="play-starters">
              {STARTERS.map(({ icon: Icon, text }) => (
                <button key={text} type="button" className="play-starter" onClick={() => props.onSend(text)}>
                  <Icon size={16} />
                  <span>{text}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {props.messages.map((m, i) => {
          if (m.role === "user") {
            const raw = renderContent(m.content);
            if (!raw) return null;
            // A learner's own turn was recorded as text written for the model.
            // Show them what they did, not how it was labelled for the prompt.
            return <UserTurn key={m.id} body={describeTranscript(raw)} />;
          }
          if (m.role !== "assistant") return null;
          const parts = partsOf(m.content);
          if (!parts.length) return null;
          // One answer is often several API messages with tool rounds between
          // them. Tool results are user-role rows nobody sees, so look past
          // them to decide whether this continues the previous answer.
          let prev = i - 1;
          while (prev >= 0 && props.messages[prev]!.role === "user" && !renderContent(props.messages[prev]!.content)) prev--;
          const continued = prev >= 0 && props.messages[prev]!.role === "assistant";
          return (
            <AssistantTurn
              key={m.id}
              continued={continued}
              parts={parts}
              runs={props.runs}
              busy={props.busy}
              liveWidget={props.liveWidget}
              onShowWidget={props.onShowWidget}
            />
          );
        })}

        {props.streaming && (
          <div className="play-msg assistant">
            <TutorAvatar live />
            <div className="play-msg-body">
              <div className="play-msg-text play-streaming">
                <Markdown>{props.streaming}</Markdown>
              </div>
            </div>
          </div>
        )}

        {props.busy && !props.streaming && (
          <div className="play-msg assistant pending">
            <TutorAvatar live />
            <div className="play-msg-body">
              {props.activeTool ? (
                <span className="play-tool">
                  <span className="play-spinner" aria-hidden="true" />
                  {toolCopy(props.activeTool)}
                </span>
              ) : (
                <span className="play-dots" aria-label="Thinking">
                  <i />
                  <i />
                  <i />
                </span>
              )}
            </div>
          </div>
        )}

        {props.error && (
          <p className="play-alert" role="alert">
            <WarningCircleIcon size={16} weight="fill" />
            <span>{props.error}</span>
          </p>
        )}
      </div>

      <div className="play-tutor-foot">
        {props.commands.length > 0 && (
          <div className="play-commands" role="group" aria-label="Quick commands">
            {props.commands.slice(0, 8).map((c) => (
              <button
                key={c.name}
                type="button"
                className="play-command"
                title={c.description}
                disabled={props.busy}
                onClick={() => props.onCommand(c.name)}
              >
                /{c.name}
              </button>
            ))}
          </div>
        )}

        <div className="play-composer">
          <label htmlFor="tutor-input" className="sr-only">
            Message the tutor
          </label>
          <textarea
            id="tutor-input"
            ref={ta}
            rows={1}
            value={draft}
            placeholder={props.busy ? "The tutor is answering…" : "Ask about this lesson"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <button
            type="button"
            className="play-send"
            onClick={submit}
            disabled={!draft.trim() || props.busy}
            aria-label="Send"
          >
            <ArrowUpIcon size={16} weight="bold" />
          </button>
        </div>
        <p className="play-composer-hint">
          <kbd className="ui-kbd">Enter</kbd> to send · <kbd className="ui-kbd">Shift</kbd>+<kbd className="ui-kbd">Enter</kbd> new line
        </p>
      </div>
    </div>
  );
}
