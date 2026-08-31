"use client";

import { useEffect, useRef, useState } from "react";
import type Anthropic from "@anthropic-ai/sdk";
import {
  ArrowUpIcon,
  BookOpenTextIcon,
  StopIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { Markdown } from "@/components/markdown";
import { describeTranscript } from "@/lib/tutor/turn-display";
import type { ChatMessage } from "@/components/session-shell";

export interface TutorCommand {
  name: string;
  description: string;
}

export interface TutorDockProps {
  messages: ChatMessage[];
  streaming: string;
  thinking: boolean;
  busy: boolean;
  activeTool: string | null;
  error: string | null;
  commands: TutorCommand[];
  /** What the tutor can currently see, shown so it is not a mystery. */
  context: { lessonTitle: string; lessonId: number; done: number; total: number };
  onSend: (text: string) => void;
  onCommand: (command: string) => void;
  onStop: () => void;
}

/** Content blocks to displayable text. A tool_use block becomes a one-liner. */
function renderContent(content: ChatMessage["content"]): string {
  if (typeof content === "string") return content;
  return content
    .map((block) => {
      switch (block.type) {
        case "text":
          return block.text;
        case "tool_use":
          return `\`${(block as Anthropic.ToolUseBlockParam).name}\``;
        default:
          return "";
      }
    })
    .filter(Boolean)
    .join("\n\n");
}

/**
 * One turn in the log.
 *
 * Long answers collapse. Nothing capped a turn before, against a 32,000-token
 * output ceiling, so a single answer could push everything that came before it
 * — including the learner's own question — off the top of a narrow dock. The
 * cap is a scroll-and-expand rather than a truncation: the whole answer is
 * always there, it just stops being the only thing on screen.
 *
 * The threshold is deliberately generous. Most turns should be well under it,
 * and one that is not is a signal about the prompt, not about the dock.
 */
const LONG_TURN_CHARS = 900;

function Turn({ role, body }: { role: ChatMessage["role"]; body: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = body.length > LONG_TURN_CHARS;

  return (
    <div className={`turn ${role}`}>
      <span className="turn-who">{role === "user" ? "You" : "Tutor"}</span>
      <div className="turn-body" data-clamped={long && !expanded ? "true" : undefined}>
        <Markdown>{body}</Markdown>
      </div>
      {long && (
        <button
          type="button"
          className="turn-more"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          {expanded ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

/**
 * The tutor.
 *
 * A dock rather than a chat sidebar. The context strip above the log is the
 * difference between the two: it states what the tutor can actually see right
 * now, so its answers do not read as a general-purpose assistant guessing.
 */
export function TutorDock(props: TutorDockProps) {
  const [draft, setDraft] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const pinned = useRef(true);

  // Follow the tail only while the reader is already at the bottom. Yanking
  // someone back down while they are re-reading an earlier answer is worse
  // than not following at all.
  useEffect(() => {
    const el = logRef.current;
    if (!el || !pinned.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [props.messages.length, props.streaming, props.activeTool]);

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
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [draft]);

  const submit = () => {
    const text = draft.trim();
    if (!text || props.busy) return;
    setDraft("");
    pinned.current = true;
    props.onSend(text);
  };

  const empty = props.messages.length === 0 && !props.streaming && !props.busy;

  return (
    <>
      <div className="tutor-head">
        <span className={`status ${props.busy ? "status-live" : "status-idle"}`}>
          {props.busy ? "Working" : "Ready"}
        </span>
        <span className="tutor-name">Tutor</span>
        <span className="spacer" />
        {props.busy && (
          <button type="button" className="btn btn-quiet btn-sm" onClick={props.onStop}>
            <StopIcon size={13} weight="fill" />
            Stop
          </button>
        )}
      </div>

      <p className="tutor-context">
        <BookOpenTextIcon size={13} />
        <span className="truncate">
          Reading <strong>{props.context.lessonTitle || `lesson ${props.context.lessonId}`}</strong>
        </span>
        <span className="spacer" />
        <span className="num">
          {props.context.done}/{props.context.total} done
        </span>
      </p>

      <div className="tutor-log pane-scroll" ref={logRef} onScroll={onScroll}>
        {empty && (
          <div className="stack-3">
            <p className="small dim">
              It has the curriculum, this lesson, and how far you have got. Ask
              it something specific and it will teach from there.
            </p>
            <div className="stack-2">
              {[
                "Start me on the first thing I actually need",
                "I did not follow the last paragraph",
                "Show me this with a worked example",
              ].map((s) => (
                <button
                  key={s}
                  type="button"
                  className="btn btn-sm"
                  style={{ justifyContent: "flex-start", textAlign: "left", whiteSpace: "normal", height: "auto", paddingBlock: 8 }}
                  onClick={() => props.onSend(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {props.messages.map((m) => {
          const raw = renderContent(m.content);
          if (!raw) return null;
          // A learner's own turn was recorded as text written for the model.
          // Show them what they did, not how it was labelled for the prompt.
          const body = m.role === "user" ? describeTranscript(raw) : raw;
          return (
            <Turn key={m.id} role={m.role} body={body} />
          );
        })}

        {props.thinking && !props.streaming && (
          <p className="turn-tool">
            <span className="status status-live" aria-hidden="true" />
            thinking
          </p>
        )}
        {props.activeTool && (
          <p className="turn-tool">
            <span className="status status-live" aria-hidden="true" />
            {props.activeTool}
          </p>
        )}

        {props.streaming && (
          <div className="turn assistant">
            <span className="turn-who">Tutor</span>
            <div className="turn-body">
              <Markdown>{props.streaming}</Markdown>
            </div>
          </div>
        )}

        {props.error && (
          <p className="notice notice-danger" role="alert">
            <WarningCircleIcon size={15} />
            <span>{props.error}</span>
          </p>
        )}
      </div>

      {props.commands.length > 0 && (
        <div className="tutor-suggest">
          {props.commands.slice(0, 6).map((c) => (
            <button
              key={c.name}
              type="button"
              className="btn btn-sm"
              title={c.description}
              disabled={props.busy}
              onClick={() => props.onCommand(c.name)}
            >
              /{c.name}
            </button>
          ))}
        </div>
      )}

      <div className="composer">
        <label htmlFor="tutor-input" className="sr-only">
          Message the tutor
        </label>
        <textarea
          id="tutor-input"
          ref={ta}
          className="textarea"
          rows={1}
          value={draft}
          placeholder="Ask about this lesson"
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
          className="btn btn-primary btn-icon"
          onClick={submit}
          disabled={!draft.trim() || props.busy}
          aria-label="Send"
        >
          <ArrowUpIcon size={16} weight="bold" />
        </button>
      </div>
    </>
  );
}
