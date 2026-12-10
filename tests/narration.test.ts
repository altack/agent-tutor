import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseRange } from "@/lib/course/byte-range";
import { lessonBlocks } from "@/lib/course/narration-blocks";
import type { CourseSnapshot, Lesson } from "@/lib/course/types";

/**
 * Narration: the block numbering both sides share, the script clean-up that
 * stands between model output and a voice, byte ranges for seeking, and the
 * audio's trip through a snapshot.
 *
 * `SNAPSHOT_ROOT` and the builder role are read at module evaluation, so the
 * modules that touch snapshots are imported after the environment is set.
 */

let root: string;
let snap: typeof import("@/lib/course/snapshot");
let narr: typeof import("@/lib/course/narration");

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "agent-tutor-narr-"));
  process.env.SNAPSHOT_ROOT = root;
  process.env.AGENT_TUTOR_ROLE = "builder";
  snap = await import("@/lib/course/snapshot");
  narr = await import("@/lib/course/narration");
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true }).catch(() => {});
});

const BODY = [
  "# Signals",
  "",
  "A signal holds a value.",
  "",
  "```ts",
  "const count = signal(0);",
  "```",
  "",
  "- read it with `count()`",
  "- set it with **count.set**",
  "",
  "[ref]: https://example.com",
  "",
  "## Next",
  "",
  "That is all.",
].join("\n");

describe("lessonBlocks", () => {
  it("numbers the blocks the pane draws, without the repeated title, space or link definitions", () => {
    const blocks = lessonBlocks(BODY, "Signals");
    expect(blocks.map((b) => b.kind)).toEqual(["paragraph", "code", "list", "heading", "paragraph"]);
    expect(blocks.map((b) => b.index)).toEqual([0, 1, 2, 3, 4]);
    expect(blocks[1]!.text).toContain("signal(0)");
  });

  it("keeps a leading heading that is not the title", () => {
    expect(lessonBlocks(BODY, "Something else")[0]!.kind).toBe("heading");
  });
});

describe("script clean-up", () => {
  it("strips what a voice would read as symbols", () => {
    expect(narr.speakable("Call `count.set(5)` and see **the** [docs](https://x.y) at https://a.b now")).toBe(
      "Call count.set(5) and see the docs at now",
    );
    expect(narr.speakable("## Heading\n> quoted\n- item")).toBe("Heading quoted item");
  });

  it("pulls out-of-order and out-of-range blocks forward, never back", () => {
    const script = narr.normalizeScript(
      [
        { block: 1, tone: "warm", text: "First." },
        { block: 0, tone: "calm", text: "Goes back." },
        { block: 99, tone: "loud", text: "Too far." },
        { block: "x", text: "No number." },
        { block: 2, text: "   " },
      ],
      5,
      100,
    );
    expect(script.map((s) => s.block)).toEqual([1, 1, 4, 4]);
    expect(script.map((s) => s.tone)).toEqual(["warm", "calm", "calm", "calm"]);
  });

  it("stops at the word budget, with some give", () => {
    const long = Array.from({ length: 10 }, (_, i) => ({ block: i, tone: "calm", text: "one two three four five" }));
    expect(narr.normalizeScript(long, 10, 20)).toHaveLength(4);
  });

  it("refuses a script with nothing to say", () => {
    expect(() => narr.normalizeScript([{ block: 0, text: "``` ```" }], 3, 100)).toThrow(/empty/);
    expect(() => narr.normalizeScript("nope", 3, 100)).toThrow(/no segments/);
  });

  it("reads the prose as written in plain mode, skipping code", () => {
    const lesson = { id: 1, title: "Signals", content: BODY } as Lesson;
    const script = narr.plainScript(lesson);
    expect(script.map((s) => s.block)).toEqual([0, 2, 3, 4]);
    expect(script[1]!.text).toBe("read it with count(). set it with count.set.");
    expect(script[2]!.text).toBe("Next.");
  });

  it("sizes the script from the lesson", () => {
    const { target, max } = narr.scriptBudget(lessonBlocks(BODY, "Signals"));
    expect(target).toBe(120);
    expect(max).toBe(156);
  });
});

describe("byte ranges", () => {
  it("serves the whole file without a usable Range header", () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange("items=0-1", 100)).toBeNull();
    expect(parseRange("bytes=-", 100)).toBeNull();
  });

  it("reads open, closed and suffix ranges", () => {
    expect(parseRange("bytes=10-", 100)).toEqual({ start: 10, end: 99 });
    expect(parseRange("bytes=10-19", 100)).toEqual({ start: 10, end: 19 });
    expect(parseRange("bytes=90-500", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-30", 100)).toEqual({ start: 70, end: 99 });
  });

  it("refuses a range past the end", () => {
    expect(parseRange("bytes=100-", 100)).toBe("unsatisfiable");
    expect(parseRange("bytes=20-10", 100)).toBe("unsatisfiable");
    expect(parseRange("bytes=-0", 100)).toBe("unsatisfiable");
  });
});

describe("narration in a snapshot", () => {
  const audio = new Uint8Array([0xff, 0xfb, 1, 2, 3, 4]);
  const lesson = (id: number, content: string, narrated: boolean): Lesson => ({
    id,
    title: `L${id}`,
    estimatedMinutes: 5,
    objectives: [],
    content,
    ...(narrated
      ? {
          narration: {
            file: "ignored.mp3",
            durationS: 3,
            voice: "test",
            contentHash: snap.narrationHash(content),
            segments: [{ block: 0, start: 0, end: 3, text: "Hello." }],
            audio,
          },
        }
      : {}),
  });
  const definition = (lessons: Lesson[]): Omit<CourseSnapshot, "dir" | "version" | "courseId"> => ({
    createdAt: "2026-01-01T00:00:00.000Z",
    sourceManifest: { sources: [], fetchedAt: "2026-01-01T00:00:00.000Z" },
    metadata: {
      name: "N",
      slug: "n",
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
    phases: [{ id: "0", title: "P", lessons }],
  });

  it("writes the audio to its own file and keeps it out of the lesson JSON", async () => {
    const written = await snap.writeSnapshot({
      courseId: "narr",
      version: "1.0.0",
      snapshot: definition([lesson(1, "one", true), lesson(2, "two", false)]),
    });
    expect(written.narrationDropped).toEqual([]);
    const loaded = await snap.loadSnapshot("narr", "1.0.0");
    expect(new Uint8Array(await snap.readNarration(loaded, 1))).toEqual(audio);
    await expect(snap.readNarration(loaded, 2)).rejects.toThrow(snap.SnapshotError);

    const json = JSON.parse(await readFile(path.join(written.dir, "lessons", "1.json"), "utf8"));
    expect(json.narration.file).toBe("1.mp3");
    expect(json.narration.audio).toBeUndefined();
    expect(snap.narrationCurrent(json)).toBe(true);
  });

  it("carries the audio into the next version, and drops it where the body changed", async () => {
    const { snapshot } = await snap.loadDefinition("narr", "1.0.0");
    const first = snapshot.phases[0]!.lessons[0]!;
    expect(first.narration?.audio).toEqual(audio);

    const kept = await snap.writeSnapshot({ courseId: "narr", version: "1.0.1", snapshot });
    expect(kept.narrationDropped).toEqual([]);

    first.content = "one, revised";
    const revised = await snap.writeSnapshot({ courseId: "narr", version: "1.0.2", snapshot });
    expect(revised.narrationDropped).toEqual([1]);
    const loaded = await snap.loadSnapshot("narr", "1.0.2");
    expect((await snap.readLesson(loaded, 1)).narration).toBeUndefined();
    await expect(snap.readNarration(loaded, 1)).rejects.toThrow(snap.SnapshotError);
  });

  it("refuses a narration without audio", async () => {
    const bare = lesson(1, "one", true);
    delete bare.narration!.audio;
    await expect(snap.writeSnapshot({ courseId: "narr", version: "2.0.0", snapshot: definition([bare]) })).rejects.toThrow(
      /no audio/,
    );
  });
});
