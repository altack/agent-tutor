import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CourseSnapshot } from "@/lib/course/types";
import type { TutorEvent } from "@/lib/tutor/events";
import type { ToolContext } from "@/lib/tutor/tools";
import { containsPassage, normalizePassage, passageLead } from "@/lib/course/passage";

/**
 * The tutor pointing at part of a lesson. The tool checks the quote against
 * the lesson body, scrolls only the lesson on screen, and leaves any other
 * lesson to a card the learner chooses to follow.
 */

describe("passage matching", () => {
  it("ignores markup and typography on either side", () => {
    expect(containsPassage("A **signal** holds `writable` state.", "a signal holds writable state")).toBe(true);
    expect(containsPassage("A signal holds writable state.", "A **signal** holds `writable`")).toBe(true);
    expect(containsPassage("It’s derived — never set", "it's derived - never set")).toBe(true);
    expect(containsPassage("See [the docs](https://x.dev/a) first", "see the docs first")).toBe(true);
  });

  it("does not match what is not there, or nothing", () => {
    expect(containsPassage("A signal holds state.", "a computed holds state")).toBe(false);
    expect(containsPassage("anything", "  ")).toBe(false);
  });

  it("keeps the first words for a quote that spans two blocks", () => {
    expect(passageLead("One two three four five six seven eight nine ten", 3)).toBe("one two three");
    expect(normalizePassage(["  ## Title", "", ""].join("\n"))).toBe("title");
  });
});

let root: string;
let snapshot: CourseSnapshot;
let tools: typeof import("@/lib/tutor/tools");

const definition: Omit<CourseSnapshot, "dir" | "version" | "courseId"> = {
  createdAt: "2026-01-01T00:00:00.000Z",
  sourceManifest: { sources: [], fetchedAt: "2026-01-01T00:00:00.000Z" },
  metadata: {
    name: "Placement",
    slug: "passage",
    description: "d",
    difficulty: "beginner",
    language: "en",
    tags: [],
    estimatedHours: 1,
    targetAudience: "t",
    prerequisites: [],
  },
  agentConfig: {
    persona: { name: "T", personality: "p", expertise: [], tone: "casual" },
    pedagogy: {
      approach: "code-first",
      pacing: "adaptive",
      maxConceptsPerMessage: 1,
      alwaysShowCodeFirst: true,
      useRunningExample: false,
      runningExampleSuggestions: [],
      challengeAfterEachConcept: true,
    },
    commands: {},
    systemPromptExtensions: "",
  },
  runtime: { languages: ["typescript"] },
  phases: [
    {
      id: "0",
      title: "Only Phase",
      lessons: [
        {
          id: 1,
          title: "No exercise",
          estimatedMinutes: 5,
          objectives: [],
          content: [
            "## Signals",
            "",
            "A **signal** holds `writable` state.",
            "",
            "- First item here",
            "- Second [item](https://example.com) there",
          ].join("\n"),
        },
        {
          id: 2,
          title: "Has exercise",
          estimatedMinutes: 5,
          objectives: [],
          content: "two",
          exercise: { id: "ex2", title: "Ex", instructions: "do it", hints: [], timeout: 1000 },
        },
      ],
    },
  ],
};

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "agent-tutor-passage-"));
  process.env.SNAPSHOT_ROOT = root;
  process.env.AGENT_TUTOR_ROLE = "builder";
  // tools.ts imports the db module, which wants a URL at import. Nothing here
  // queries it: postgres.js connects on first use.
  process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
  const snap = await import("@/lib/course/snapshot");
  await snap.writeSnapshot({ courseId: "passage", version: "1.0.0", snapshot: definition });
  snapshot = await snap.loadSnapshot("passage", "1.0.0");
  tools = await import("@/lib/tutor/tools");
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true }).catch(() => {});
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true }).catch(() => {});
});

async function show(viewing: number, input: Record<string, unknown>) {
  const events: TutorEvent[] = [];
  const ctx: ToolContext = {
    sessionId: "s",
    learnerId: "l",
    courseId: "passage",
    snapshot,
    currentLesson: 1,
    viewingLesson: viewing,
    emit: (e) => events.push(e),
  };
  const result = await tools.runTool(ctx, { type: "tool_use", id: "toolu_p", name: "showPassage", input } as never);
  return { events, result };
}

describe("showPassage", () => {
  it("scrolls the lesson on screen to a quote from it", async () => {
    const { events, result } = await show(1, { lessonId: 1, quote: "a signal holds writable state" });
    expect(result.is_error).toBeFalsy();
    expect(events).toContainEqual({ type: "point", lessonId: 1, quote: "a signal holds writable state" });
    expect(String(result.content)).toMatch(/Scrolled/);
  });

  it("points at the top when there is no quote", async () => {
    const { events } = await show(1, { lessonId: 1 });
    expect(events).toContainEqual({ type: "point", lessonId: 1, quote: null });
  });

  it("never moves the learner to another lesson", async () => {
    const { events, result } = await show(2, { lessonId: 1, quote: "First item here", reason: "It defines it" });
    expect(events.some((e) => e.type === "point")).toBe(false);
    expect(String(result.content)).toMatch(/not on their screen/);
  });

  it("refuses a quote the lesson does not contain, and a lesson that does not exist", async () => {
    const missing = await show(1, { lessonId: 1, quote: "computed recomputes lazily" });
    expect(missing.result.is_error).toBe(true);
    expect(missing.events.some((e) => e.type === "point")).toBe(false);
    const nowhere = await show(1, { lessonId: 99 });
    expect(nowhere.result.is_error).toBe(true);
  });
});
