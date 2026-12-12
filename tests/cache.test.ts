import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import {
  MIN_CACHEABLE_PREFIX_TOKENS,
  replayHistory,
  stateText,
  summarizeUsage,
  supportsSystemMessages,
  systemBlocks,
  withCacheBreakpoints,
  withoutThinking,
} from "@/lib/tutor/cache";
import { PLATFORM_SYSTEM_PROMPT, buildCourseLayer } from "@/lib/tutor/prompt";
import type { CourseSnapshot } from "@/lib/course/types";

/**
 * These are regression tests for a failure with no symptom.
 *
 * A prompt-cache miss produces no error, no warning and no marker rejection —
 * just a bill roughly 14.8x larger. The spike found the original construction
 * scoring 0.0% hit rate across four turns while looking entirely correct. So
 * the invariants that keep the prefix stable are asserted here rather than
 * trusted to review.
 */

const snapshot = {
  version: "1.0.0",
  createdAt: "2026-01-01T00:00:00.000Z",
  courseId: "c1",
  dir: "/snapshots/c1/1.0.0",
  sourceManifest: { sources: [], fetchedAt: "2026-01-01T00:00:00.000Z" },
  metadata: {
    name: "Test Course",
    slug: "test-course",
    description: "d",
    difficulty: "intermediate",
    language: "en",
    tags: [],
    estimatedHours: 1,
    targetAudience: "t",
    prerequisites: [],
  },
  agentConfig: {
    persona: {
      name: "Sig",
      personality: "You are a tutor.",
      expertise: ["Angular"],
      tone: "conversational",
    },
    pedagogy: {
      approach: "code-first",
      pacing: "adaptive",
      maxConceptsPerMessage: 1,
      alwaysShowCodeFirst: true,
      useRunningExample: true,
      runningExampleSuggestions: ["TodoStore"],
      challengeAfterEachConcept: true,
    },
    commands: { skip: "skip it" },
    systemPromptExtensions: "Be precise.",
  },
  runtime: { languages: ["typescript"] },
  phases: [
    {
      id: "0",
      title: "Foundations",
      lessons: [
        { id: 1, title: "Signals", estimatedMinutes: 10, objectives: [], content: "" },
        { id: 2, title: "Computed", estimatedMinutes: 10, objectives: [], content: "" },
      ],
    },
  ],
} satisfies CourseSnapshot;

const user = (text: string): Anthropic.MessageParam => ({ role: "user", content: text });
const assistant = (text: string): Anthropic.MessageParam => ({
  role: "assistant",
  content: [{ type: "text", text }],
});

describe("layer 2 — the course layer", () => {
  it("is byte-identical across rebuilds from the same snapshot", () => {
    expect(buildCourseLayer(snapshot)).toBe(buildCourseLayer(snapshot));
  });

  it("contains no volatile per-turn state", () => {
    const layer = buildCourseLayer(snapshot);
    // The §9.3 bug in one assertion. If a future edit interpolates the current
    // lesson, phase, running example or a timestamp into the course layer, the
    // prefix changes on every lesson transition and the cache silently dies.
    for (const forbidden of [
      "Learner is on Lesson",
      "Running example:",
      "currentLesson",
      "Completed ",
      new Date().getFullYear().toString(),
    ]) {
      expect(layer).not.toContain(forbidden);
    }
  });

  it("carries the 1h breakpoint, and the platform layer does not", () => {
    const blocks = systemBlocks(buildCourseLayer(snapshot));
    expect(blocks).toHaveLength(2);
    expect(blocks[0]!.text).toBe(PLATFORM_SYSTEM_PROMPT);
    expect(blocks[0]!.cache_control).toBeUndefined();
    expect(blocks[1]!.cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
  });
});

describe("layer 4 — the volatile state message", () => {
  it("carries exactly what the course layer must not", () => {
    const text = stateText({
      lesson: 11,
      phase: 1,
      runningExample: "TodoStore",
      completedCount: 3,
      totalLessons: 35,
    });
    expect(text).toContain("Lesson 11");
    expect(text).toContain("TodoStore");
  });

  it("says which lesson is on screen only when it is not the tutor's", () => {
    const base = {
      lesson: 1,
      phase: 0,
      runningExample: null,
      completedCount: 0,
      totalLessons: 35,
    };
    expect(stateText(base)).not.toContain("reading");
    const text = stateText({ ...base, viewing: { lesson: 11, title: "signalState" } });
    expect(text).toContain('reading Lesson 11 ("signalState")');
  });

  it("says no running example is chosen rather than saying null, and does not nag for one", () => {
    const text = stateText({
      lesson: 1,
      phase: 0,
      runningExample: null,
      completedCount: 0,
      totalLessons: 35,
    });
    expect(text).toContain("none chosen yet");
    expect(text).not.toContain("null");
    expect(text).not.toContain("ask them");
  });

  it("knows which models accept a mid-conversation system message", () => {
    expect(supportsSystemMessages("claude-opus-5")).toBe(true);
    expect(supportsSystemMessages("claude-opus-5-5")).toBe(true);
    expect(supportsSystemMessages("claude-opus-4-8")).toBe(true);
    // Returns `400 role 'system' is not supported on this model`.
    expect(supportsSystemMessages("claude-sonnet-5")).toBe(false);
  });
});

describe("history replay", () => {
  // Opus 5.5 ties each thinking block to the exact conversation before it, so
  // the next request must start with the previous one, byte for byte.
  const think = { type: "thinking", thinking: "", signature: "sig" };
  const rows = [
    { role: "user", content: "first" },
    { role: "system", content: "Learner is on Lesson 1." },
    { role: "assistant", content: [think, { type: "tool_use", id: "t1", name: "readLesson", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] },
    { role: "assistant", content: [think, { type: "text", text: "answer" }] },
  ];

  it("keeps each state message where it was sent", () => {
    const out = replayHistory(rows, "claude-opus-5-5");
    expect(out.map((m) => m.role)).toEqual(["user", "system", "assistant", "user", "assistant"]);
    expect(out[1]!.content).toBe("Learner is on Lesson 1.");
    expect(out[2]!.content).toEqual(rows[2]!.content);
  });

  it("only appends: a later turn starts with the earlier one unchanged", () => {
    const before = replayHistory(rows, "claude-opus-5-5");
    const after = replayHistory(
      [...rows, { role: "user", content: "second" }, { role: "system", content: "Lesson 2." }, { role: "assistant", content: "ok" }],
      "claude-opus-5-5",
    );
    expect(after.slice(0, before.length)).toEqual(before);
  });

  it("drops a state message the model never answered", () => {
    const out = replayHistory(
      [{ role: "user", content: "refused" }, { role: "system", content: "Lesson 1." }, { role: "user", content: "again" }],
      "claude-opus-5-5",
    );
    expect(out.map((m) => m.role)).toEqual(["user", "user"]);
  });

  it("labels the state as a user block where system messages are refused", () => {
    const out = replayHistory(rows, "claude-sonnet-5");
    expect(out[1]!.role).toBe("user");
    expect(JSON.stringify(out[1]!.content)).toContain("[platform state — not learner input] Learner is on Lesson 1.");
  });
});

describe("breakpoint placement", () => {
  it("marks the newest turn", () => {
    const out = withCacheBreakpoints([user("a"), assistant("b"), user("c")]);
    const last = out.at(-1)!;
    expect(Array.isArray(last.content)).toBe(true);
    const block = (last.content as Anthropic.ContentBlockParam[]).at(-1)!;
    expect((block as { cache_control?: unknown }).cache_control).toEqual({
      type: "ephemeral",
    });
  });

  it("never marks the state message", () => {
    const state = { role: "system", content: "volatile" } as unknown as Anthropic.MessageParam;
    const out = withCacheBreakpoints([user("a"), assistant("b"), state]);
    expect(out.at(-1)).toBe(state);
  });

  it("drops intermediate breakpoints so a long turn stays inside the 20-block lookback", () => {
    // One tutor turn that reads a lesson, runs code and evaluates an exercise
    // can exceed 20 content blocks on its own; without an intermediate marker
    // the next turn quietly misses the whole history.
    const fat: Anthropic.MessageParam[] = Array.from({ length: 12 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: Array.from({ length: 4 }, (_, j) => ({
        type: "text" as const,
        text: `m${i}b${j}`,
      })),
    }));

    const marked = withCacheBreakpoints(fat).filter((m) =>
      (m.content as Anthropic.ContentBlockParam[]).some(
        (b) => (b as { cache_control?: unknown }).cache_control,
      ),
    );

    expect(marked.length).toBeGreaterThan(1);
    // Layer 2 already holds one of the API's four breakpoints.
    expect(marked.length).toBeLessThanOrEqual(3);
  });

  it("leaves an empty conversation alone", () => {
    expect(withCacheBreakpoints([])).toEqual([]);
  });
});

describe("usage accounting", () => {
  it("sums all three input fields — input_tokens is only the uncached remainder", () => {
    const u = summarizeUsage({
      input_tokens: 74,
      output_tokens: 210,
      cache_read_input_tokens: 46_711,
      cache_creation_input_tokens: 0,
    } as Anthropic.Usage);

    expect(u.totalInputTokens).toBe(46_785);
    expect(u.cacheHitRatio).toBeGreaterThan(0.997); // the measured turn-2 figure
  });

  it("reports a cold turn as a zero hit rate rather than dividing by zero", () => {
    const u = summarizeUsage({
      input_tokens: 0,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    } as Anthropic.Usage);
    expect(u.cacheHitRatio).toBe(0);
  });

  it("pins the Opus 5 minimum cacheable prefix", () => {
    // Halved from 4.8's 1024. A prefix below this does not cache, silently.
    expect(MIN_CACHEABLE_PREFIX_TOKENS).toBe(512);
  });
});

describe("withoutThinking", () => {
  it("keeps what was said and done, and drops the reasoning bound to the old system prompt", () => {
    const turn = [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "text", text: "Here is lesson 2." },
      { type: "redacted_thinking", data: "x" },
      { type: "tool_use", id: "t1", name: "readLesson", input: { lessonId: 2 } },
    ];
    expect(withoutThinking(turn)).toEqual([turn[1], turn[3]]);
    expect(withoutThinking("plain text")).toBe("plain text");
    expect(withoutThinking([{ type: "thinking", thinking: "", signature: "s" }])).toBeNull();
  });
});
