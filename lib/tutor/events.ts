/**
 * The turn protocol (§13.2) — the one wire format left after REST and the
 * WebSocket layer were removed.
 *
 * Client to server is a single JSON body; server to client is newline-delimited
 * JSON, one event per line.
 */
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";

export const TurnInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("message"), text: z.string().min(1).max(16_000) }),
  z.object({ kind: z.literal("command"), command: z.string().min(1).max(200) }),
  z.object({
    kind: z.literal("exercise_submit"),
    exerciseId: z.string().min(1).max(255),
    code: z.string().max(200_000),
  }),
  z.object({
    kind: z.literal("widget_interaction"),
    widgetTitle: z.string().max(255),
    detail: z.unknown(),
  }),
]);

export type TurnInput = z.infer<typeof TurnInputSchema>;

export type TutorEvent =
  | { type: "stream"; delta: string }
  | { type: "thinking"; delta: string }
  | { type: "message"; content: Anthropic.ContentBlock[] }
  | {
      type: "widget";
      title: string;
      source: Record<string, string>;
      context: Record<string, unknown>;
    }
  | { type: "progress"; currentLesson: number; currentPhase: number }
  | { type: "exercise_result"; passed: boolean; output: string }
  | { type: "tool"; name: string; phase: "start" | "end" }
  | { type: "refusal"; category: string | null }
  | { type: "error"; message: string };

/**
 * Render the learner's input into the text that enters the transcript.
 *
 * `widget_interaction` is a distinct kind rather than synthesized prose
 * specifically so a widget cannot impersonate the learner. It is described as
 * an observed interaction, never attributed to the person typing — the widget
 * runs model-authored code, and the loop only works if the tutor can tell the
 * two apart.
 */
export function renderTurnInput(input: TurnInput): string {
  switch (input.kind) {
    case "message":
      return input.text;
    case "command":
      return `[command] ${input.command}`;
    case "exercise_submit":
      return `[exercise submission: ${input.exerciseId}]\n\n\`\`\`\n${input.code}\n\`\`\``;
    case "widget_interaction":
      return (
        `[widget interaction observed — not typed by the learner]\n` +
        `widget: ${input.widgetTitle}\n` +
        `detail: ${JSON.stringify(input.detail).slice(0, 2_000)}`
      );
  }
}
