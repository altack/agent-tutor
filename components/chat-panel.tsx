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
          return `_called \`${(block as Anthropic.ToolUseBlockParam).name}\`_`;
        case "tool_result":
          return "";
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

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [props.messages.length, props.streaming]);

  const submit = () => {
    const text = draft.trim();
    if (!text || props.busy) return;
    setDraft("");
    props.onSend(text);
  };

  return (
    <section className="chat">
      <div className="commands">
        {props.commands.slice(0, 8).map((c) => (
          <button key={c} onClick={() => props.onCommand(c)} disabled={props.busy}>
            {c}
          </button>
        ))}
      </div>

      <div className="log" ref={logRef}>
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

        {props.thinking && !props.streaming && (
          <div className="msg tool">thinking…</div>
        )}
        {props.activeTool && (
          <div className="msg tool">running {props.activeTool}…</div>
        )}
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
          rows={2}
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
    </section>
  );
}
