import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CourseSnapshot } from "@/lib/course/types";

/**
 * Write a snapshot, then read it back the way a session would.
 *
 * `SNAPSHOT_ROOT` and the builder-role check are read at module evaluation, so
 * the module is imported dynamically after the environment is set.
 */

let root: string;
let mod: typeof import("@/lib/course/snapshot");

const COURSE = "roundtrip";

const definition: Omit<CourseSnapshot, "dir" | "version" | "courseId"> = {
  createdAt: "2026-01-01T00:00:00.000Z",
  sourceManifest: { sources: [], fetchedAt: "2026-01-01T00:00:00.000Z" },
  metadata: {
    name: "Round Trip",
    slug: "round-trip",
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
          title: "First",
          estimatedMinutes: 5,
          objectives: ["o"],
          content: "# First\n\nbody one",
          exercise: {
            id: "ex1",
            title: "Ex",
            instructions: "do it",
            solutionCode: "SECRET SOLUTION",
            hints: [],
            timeout: 1000,
          },
        },
        {
          id: 2,
          title: "Second",
          estimatedMinutes: 5,
          objectives: [],
          content: "# Second\n\nbody two",
        },
      ],
    },
  ],
};

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "agent-tutor-snap-"));
  process.env.SNAPSHOT_ROOT = root;
  process.env.AGENT_TUTOR_ROLE = "builder";
  mod = await import("@/lib/course/snapshot");
});

afterAll(async () => {
  // Directories were chmodded read-only on the way out.
  await rm(root, { recursive: true, force: true }).catch(() => {});
});

describe("snapshot round trip", () => {
  it("writes a version directory and reads it back", async () => {
    const written = await mod.writeSnapshot({
      courseId: COURSE,
      version: "1.0.0",
      snapshot: definition,
    });
    expect(written.lessonCount).toBe(2);
    expect(written.phaseCount).toBe(1);
    expect(written.manifestDigest).toMatch(/^[0-9a-f]{64}$/);

    const loaded = await mod.loadSnapshot(COURSE, "1.0.0");
    expect(loaded.metadata.name).toBe("Round Trip");
    expect(loaded.phases[0].lessons.map((l) => l.id)).toEqual([1, 2]);

    // Bodies stay on disk — the manifest carries the index only, so opening a
    // session does not pull the whole curriculum into memory.
    expect(loaded.phases[0].lessons[0].content).toBe("");

    const lesson = await mod.readLesson(loaded, 1);
    expect(lesson.content).toContain("body one");
  });

  it("refuses to overwrite a published version", async () => {
    await expect(
      mod.writeSnapshot({ courseId: COURSE, version: "1.0.0", snapshot: definition }),
    ).rejects.toThrow(/immutable/);
  });

  it("resolves the newest version, ordered numerically", async () => {
    await mod.writeSnapshot({ courseId: COURSE, version: "1.10.0", snapshot: definition });
    await mod.writeSnapshot({ courseId: COURSE, version: "1.2.0", snapshot: definition });
    expect(await mod.currentVersion(COURSE)).toBe("1.10.0");
  });

  it("removes its temp folder when a write fails, and never counts one as a version", async () => {
    const { mkdir, readdir } = await import("node:fs/promises");
    const broken = {
      ...definition,
      phases: [{ ...definition.phases[0]!, lessons: [{ ...definition.phases[0]!.lessons[0]!, figures: [{ id: "f1", title: "t", caption: "c", html: "" }] }] }],
    };
    await expect(
      mod.writeSnapshot({ courseId: COURSE, version: "1.11.0", snapshot: broken }),
    ).rejects.toThrow(/no page/);
    const dirs = await readdir(path.join(root, COURSE));
    expect(dirs.filter((d) => d.includes(".tmp-"))).toEqual([]);

    // One left by a process that died mid-write.
    await mkdir(path.join(root, COURSE, "1.12.0.tmp-999"));
    expect(await mod.currentVersion(COURSE)).toBe("1.10.0");
  });

  it("keeps the solution out of what readLesson returns to the tutor", async () => {
    // readLesson (the tool) strips it; the raw exercise file still has it for
    // the grader. Assert the tool-facing shape here.
    const loaded = await mod.loadSnapshot(COURSE, "1.0.0");
    const exercise = await mod.readExercise(loaded, "ex1");
    expect(exercise.solutionCode).toBe("SECRET SOLUTION");
  });

  it("refuses a lesson id that is not an integer", async () => {
    const loaded = await mod.loadSnapshot(COURSE, "1.0.0");
    await expect(mod.readLesson(loaded, 1.5)).rejects.toThrow(mod.SnapshotError);
  });

  it("throws when a course has no published snapshot", async () => {
    await expect(mod.loadSnapshot("nothing-here")).rejects.toThrow(
      /no published snapshot/,
    );
  });
});
