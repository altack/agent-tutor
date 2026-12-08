import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CourseSnapshot } from "@/lib/course/types";
import type { TutorEvent } from "@/lib/tutor/events";
import type { ToolContext } from "@/lib/tutor/tools";

/**
 * Where a widget lands.
 *
 * The pane shows a widget only over the lesson it is stamped with. It used to
 * be stamped with the tutor's progress lesson, so a widget written in answer to
 * a lesson-11 submission, from a learner on lesson 1 by progress, went nowhere
 * the learner could see. These run the real emitWidget handler against a real
 * snapshot on disk.
 */

let root: string;
let snapshot: CourseSnapshot;
let tools: typeof import("@/lib/tutor/tools");

const definition: Omit<CourseSnapshot, "dir" | "version" | "courseId"> = {
  createdAt: "2026-01-01T00:00:00.000Z",
  sourceManifest: { sources: [], fetchedAt: "2026-01-01T00:00:00.000Z" },
  metadata: {
    name: "Placement",
    slug: "placement",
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
        { id: 1, title: "No exercise", estimatedMinutes: 5, objectives: [], content: "one" },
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
  root = await mkdtemp(path.join(tmpdir(), "agent-tutor-place-"));
  process.env.SNAPSHOT_ROOT = root;
  process.env.AGENT_TUTOR_ROLE = "builder";
  // tools.ts imports the db module, which wants a URL at import. Nothing here
  // queries it: postgres.js connects on first use.
  process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
  const snap = await import("@/lib/course/snapshot");
  await snap.writeSnapshot({ courseId: "placement", version: "1.0.0", snapshot: definition });
  snapshot = await snap.loadSnapshot("placement", "1.0.0");
  tools = await import("@/lib/tutor/tools");
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true }).catch(() => {});
});

async function emit(place: { current: number; viewing: number }, slot?: string) {
  const events: TutorEvent[] = [];
  const ctx: ToolContext = {
    sessionId: "s",
    learnerId: "l",
    courseId: "placement",
    snapshot,
    currentLesson: place.current,
    viewingLesson: place.viewing,
    emit: (e) => events.push(e),
  };
  const result = await tools.runTool(ctx, {
    type: "tool_use",
    id: "toolu_1",
    name: "emitWidget",
    input: {
      title: "W",
      source: { "main.ts": "export default null" },
      contextKeys: ["lessonTitle"],
      ...(slot ? { slot } : {}),
    },
  } as never);
  const widget = events.find((e) => e.type === "widget");
  if (widget?.type !== "widget") throw new Error("no widget event");
  return { widget, result: String(result.content) };
}

describe("emitWidget placement", () => {
  it("stamps the lesson on screen, not the tutor's lesson", async () => {
    const { widget, result } = await emit({ current: 1, viewing: 2 });
    expect(widget.lessonId).toBe(2);
    // Built against the same lesson it is shown over.
    expect(widget.context.lessonTitle).toBe("Has exercise");
    // latestWidget() reads this back on reload.
    expect(result).toMatch(/over lesson 2\b/);
  });

  it("puts an exercise-slot widget in the panel when the lesson has one", async () => {
    const { widget, result } = await emit({ current: 1, viewing: 2 }, "exercise");
    expect(widget.slot).toBe("exercise");
    expect(result).toMatch(/exercise panel/);
  });

  it("moves an exercise-slot widget to the pane when the lesson has no exercise", async () => {
    const { widget, result } = await emit({ current: 2, viewing: 1 }, "exercise");
    expect(widget.slot).toBe("reader");
    expect(widget.lessonId).toBe(1);
    expect(result).toMatch(/lesson pane/);
  });
});
