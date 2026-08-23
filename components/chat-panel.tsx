"use client";

import { useEffect, useRef, useState } from "react";
import type Anthropic from "@anthropic-ai/sdk";
import { Markdown } from "@/components/markdown";
import type { ChatMessage } from "@/components/session-shell";

export interface ChatPanelProps {
  messages: ChatMessage[];
  streaming: string;
  thinking: boolean;
  busy: boolean;
  activeTool: string | null;
  error: string | null;
  commands: string[];
  onSend: (text: string) => void;
  onCommand: (command: string) => void;
  onStop: () => void;
}

/** Content blocks to displayable text. tool_use blocks show as a one-liner. */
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

export function ChatPanel(props: ChatPanelProps) {
  const [draft, setDraft] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    logRef.current?.scrollTo({
      top: logRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [props.messages.length, props.streaming, props.activeTool]);

  // Grow with the draft instead of scrolling a two-line box.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 180)}px`;
  }, [draft]);

  const submit = () => {
    const text = draft.trim();
    if (!text || props.busy) return;
    setDraft("");
    props.onSend(text);
  };

  return (
    <>
      <div className="chat-head">
        <span className="dot" />
        <strong style={{ fontSize: 13.5 }}>Tutor</strong>
        <span className="spacer" style={{ flex: 1 }} />
        <span className="xs faint">{props.busy ? "working…" : "ready"}</span>
      </div>

      <div className="commands">
        {props.commands.slice(0, 8).map((c) => (
          <button
            key={c}
            className="btn-sm btn-ghost"
            onClick={() => props.onCommand(c)}
            disabled={props.busy}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="log panel-scroll" ref={logRef}>
        {props.messages.map((m) => {
          const body = renderContent(m.content);
          if (!body) return null;
          return (
            <div key={m.id} className={`msg ${m.role}`}>
              <span className="who">{m.role === "user" ? "You" : "Tutor"}</span>
              <Markdown>{body}</Markdown>
            </div>
          );
        })}

        {props.thinking && !props.streaming && <div className="msg tool">thinking</div>}
        {props.activeTool && <div className="msg tool">{props.activeTool}</div>}

        {props.streaming && (
          <div className="msg assistant">
            <span className="who">Tutor</span>
            <Markdown>{props.streaming}</Markdown>
          </div>
        )}

        {props.error && (
          <div className="notice bad small" role="alert">
            {props.error}
          </div>
        )}
      </div>

      <div className="composer">
        <textarea
          ref={taRef}
          rows={1}
          value={draft}
          placeholder="Ask the tutor…"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {props.busy ? (
          // Aborting also aborts the upstream Claude stream, so we stop paying
          // for tokens nobody will read.
          <button onClick={props.onStop}>Stop</button>
        ) : (
          <button className="primary" onClick={submit} disabled={!draft.trim()}>
            Send
          </button>
        )}
      </div>
    </>
  );
}
