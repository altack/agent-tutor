/**
 * Prompt cache construction and telemetry (§9.3).
 *
 * This is the shape the caching spike measured against a real 46,705-token
 * course layer on `claude-opus-5`. Reproduced verbatim in structure, because
 * the difference between it and the draft it replaced was 14.8x on input cost:
 *
 *   corrected (state in messages[])   turn 2  read=46,711  write=74   hit=99.8%
 *                                     turn 3  read=46,785  write=95   hit=99.7%   <- lesson transition
 *   draft     (state in system)       turn 3  read=0       write=46,928  hit=0.0%
 *
 * Render order is tools -> system -> messages. Anything volatile placed before
 * the conversation history invalidates the entire prefix behind it.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { PLATFORM_SYSTEM_PROMPT } from "./prompt";

/**
 * The minimum cacheable prefix on Opus 5 and Opus 5.5, half of 4.8's 1024. A
 * prefix below this silently does not cache — no error, no marker rejection.
 */
export const MIN_CACHEABLE_PREFIX_TOKENS = 512;

/**
 * Models that accept a mid-conversation `{"role":"system"}` message with no
 * beta header. Sonnet 5 returns `400 role 'system' is not supported on this
 * model`; the rest were confirmed working in the spike, except Opus 5.5, which
 * the API docs list. Matched by prefix, so "claude-opus-5" alone would cover it.
 */
const SYSTEM_MESSAGE_MODELS = [
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-opus-4-8",
  "claude-fable-5",
  "claude-mythos-5",
];

export function supportsSystemMessages(model: string): boolean {
  return SYSTEM_MESSAGE_MODELS.some((m) => model.startsWith(m));
}

export interface VolatileState {
  lesson: number;
  phase: number;
  runningExample: string | null;
  completedCount: number;
  totalLessons: number;
  /**
   * The lesson on the learner's screen, when it is not `lesson`. They browsed
   * there, or submitted that lesson's exercise. Absent when the two agree.
   */
  viewing?: { lesson: number; title: string };
}

/** The layer-4 text. Identical in both the system-message and fallback paths. */
export function stateText(s: VolatileState): string {
  return [
    `Learner is on Lesson ${s.lesson}, Phase ${s.phase}.`,
    `Running example: ${s.runningExample ?? "none chosen yet"}.`,
    `Completed ${s.completedCount} of ${s.totalLessons} lessons.`,
    ...(s.viewing
      ? [
          `They are reading Lesson ${s.viewing.lesson} (${JSON.stringify(s.viewing.title)}) ` +
            "right now; a widget you emit appears over that lesson.",
        ]
      : []),
  ].join(" ");
}

/**
 * The state message as the API takes it: a mid-conversation system message
 * where the model accepts one, else a labelled user block.
 */
export function stateParam(model: string, text: string): Anthropic.MessageParam {
  if (supportsSystemMessages(model)) {
    // The non-spoofable operator channel: unlike state smuggled into a user
    // turn, a learner cannot forge this by typing.
    return { role: "system", content: text } as unknown as Anthropic.MessageParam;
  }
  // Sonnet 5 returns `400 role 'system' is not supported on this model`.
  // Same text, same caching profile, weaker injection resistance — which is
  // why the fallback labels itself.
  return {
    role: "user",
    content: [{ type: "text", text: `[platform state — not learner input] ${text}` }],
  };
}

export interface StoredMessage {
  role: string;
  content: unknown;
}

/**
 * A stored message, for a conversation that goes on under a new system
 * prompt: a learner moved to a newer version of the course. A thinking block
 * is bound to the system prompt it was written under, so the old ones would
 * be refused or dropped; they all come before any new one, and blocks may be
 * removed from the front of a conversation. Null when nothing is left.
 */
export function withoutThinking(content: unknown): unknown {
  if (!Array.isArray(content)) return content;
  const kept = content.filter(
    (b: { type?: string }) => b?.type !== "thinking" && b?.type !== "redacted_thinking",
  );
  return kept.length ? kept : null;
}

/**
 * Stored rows back into the conversation, exactly as it was sent.
 *
 * Each turn's state message stays where it was sent, right after the learner's
 * message. It used to be dropped from history, with a fresh one appended at the
 * end of every request. That edits history. On Opus 5.5 a thinking block is
 * valid only alongside the exact conversation that produced it, so every turn
 * after the first replayed blocks whose prefix had changed: a 400, or the
 * reasoning thrown away. Append-only also keeps more of the prefix cacheable.
 *
 * A state row with no assistant reply after it is left out: a turn that failed
 * or was refused before the model answered. A system message must be followed
 * by an assistant turn, and no thinking block was produced after it.
 */
export function replayHistory(rows: StoredMessage[], model: string): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  rows.forEach((r, i) => {
    if (r.role === "system") {
      if (typeof r.content === "string" && rows[i + 1]?.role === "assistant") {
        out.push(stateParam(model, r.content));
      }
      return;
    }
    out.push({
      role: r.role as "user" | "assistant",
      content: r.content as Anthropic.MessageParam["content"],
    });
  });
  return out;
}

/**
 * Layers 0-2. `tools` renders at position 0, so the list is a module constant
 * sorted by name and NEVER assembled per course or per learner — a per-course
 * tool list means nothing caches across courses.
 *
 * The breakpoint goes on the course layer, not on the platform prompt: layer 1
 * alone is small and shared, and marking it separately would spend one of the
 * four available breakpoints for nothing.
 */
export function systemBlocks(courseLayer: string): Anthropic.TextBlockParam[] {
  return [
    { type: "text", text: PLATFORM_SYSTEM_PROMPT },
    {
      type: "text",
      text: courseLayer,
      // 1h, not the 5-minute default. Learners read, type, and think; gaps
      // between turns routinely exceed five minutes. The 1h write costs 2x
      // instead of 1.25x and breaks even after three reads — a session has
      // dozens.
      cache_control: { type: "ephemeral", ttl: "1h" },
    },
  ];
}

/** Blocks a single message contributes to the 20-block lookback budget. */
function blockCount(m: Anthropic.MessageParam): number {
  return typeof m.content === "string" ? 1 : m.content.length;
}

/**
 * Place cache breakpoints across the conversation.
 *
 * Two rules, both of which bite silently:
 *
 *  1. The newest turn gets a breakpoint on its last content block, so the next
 *     turn reads everything up to and including this one.
 *  2. A breakpoint searches back at most 20 CONTENT BLOCKS for a prior entry.
 *     One tutor turn that reads a lesson, runs code, and evaluates an exercise
 *     can exceed that on its own, and then the next turn quietly misses the
 *     whole history. So an intermediate breakpoint is dropped roughly every 15
 *     blocks walking backwards.
 *
 * The API allows 4 breakpoints total, one of which layer 2 already holds. This
 * places at most 3.
 */
export function withCacheBreakpoints(
  messages: Anthropic.MessageParam[],
): Anthropic.MessageParam[] {
  if (messages.length === 0) return messages;

  const MAX_MESSAGE_BREAKPOINTS = 3;
  const LOOKBACK_BUDGET = 15; // of the API's 20, with headroom

  const marks = new Set<number>();
  let blocksSinceMark = 0;

  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    // A `{"role":"system"}` state message never carries a breakpoint; the
    // conversation turn before it does.
    if (m.role !== "user" && m.role !== "assistant") continue;

    if (marks.size === 0) {
      marks.add(i);
      blocksSinceMark = 0;
      continue;
    }
    blocksSinceMark += blockCount(m);
    if (blocksSinceMark >= LOOKBACK_BUDGET && marks.size < MAX_MESSAGE_BREAKPOINTS) {
      marks.add(i);
      blocksSinceMark = 0;
    }
  }

  return messages.map((m, i) => (marks.has(i) ? markLastBlock(m) : m));
}

function markLastBlock(m: Anthropic.MessageParam): Anthropic.MessageParam {
  const blocks: Anthropic.ContentBlockParam[] =
    typeof m.content === "string"
      ? [{ type: "text", text: m.content }]
      : [...m.content];

  const last = blocks.at(-1);
  if (!last) return m;

  // `cache_control` is not valid on every block type. Text, tool_use,
  // tool_result and the media blocks accept it; thinking blocks do not.
  if (last.type === "thinking" || last.type === "redacted_thinking") return m;

  blocks[blocks.length - 1] = {
    ...last,
    cache_control: { type: "ephemeral" },
  } as Anthropic.ContentBlockParam;

  return { ...m, content: blocks };
}

// --- Telemetry --------------------------------------------------------------

export interface UsageReport {
  uncachedTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  totalInputTokens: number;
  cacheHitRatio: number;
}

/**
 * `input_tokens` reports only the UNCACHED REMAINDER. Total prompt size is the
 * sum of all three input fields — reading `input_tokens` alone is how a
 * regression hides.
 */
export function summarizeUsage(usage: Anthropic.Usage): UsageReport {
  const cacheReadTokens = usage.cache_read_input_tokens ?? 0;
  const cacheWriteTokens = usage.cache_creation_input_tokens ?? 0;
  const uncachedTokens = usage.input_tokens ?? 0;
  const totalInputTokens = uncachedTokens + cacheReadTokens + cacheWriteTokens;
  return {
    uncachedTokens,
    cacheReadTokens,
    cacheWriteTokens,
    outputTokens: usage.output_tokens ?? 0,
    totalInputTokens,
    cacheHitRatio: totalInputTokens ? cacheReadTokens / totalInputTokens : 0,
  };
}

/**
 * A session whose reads stay at zero from turn two onward has a silent
 * invalidator and should page someone (§16.4). Called by the session loop after
 * every turn; deliberately loud, because the failure has no other symptom.
 */
export function assertCacheHealthy(turnSeq: number, u: UsageReport): void {
  if (turnSeq >= 2 && u.cacheReadTokens === 0 && u.totalInputTokens > MIN_CACHEABLE_PREFIX_TOKENS) {
    console.error(
      `[cache] turn ${turnSeq}: cache_read_input_tokens = 0 over a ${u.totalInputTokens}-token prompt. ` +
        `Something volatile moved ahead of the history. This costs ~14.8x.`,
    );
  }
}
