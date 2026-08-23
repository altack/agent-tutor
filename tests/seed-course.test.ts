import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildCourseDefinition } from "@/scripts/seed-course";

/**
 * The seed course is Phase 0's proof that the layers below it have something
 * true to run against. These assertions are about the SNAPSHOT being sound, not
 * about the pedagogy — a lesson whose body silently came out empty would still
 * publish, still load, and only fail when a learner reached it.
 */

const SOURCE_ROOT =
  process.env.SEED_SOURCE_ROOT ?? "C:/Git/learn-signal-store";
const haveSources = existsSync(path.join(SOURCE_ROOT, "GUIDE.md"));

describe.skipIf(!haveSources)("seed course assembly", () => {
  it("produces 35 lessons across 7 phases", async () => {
    const def = await buildCourseDefinition();
    const phases = def.snapshot.phases;
    expect(phases).toHaveLength(7);
    expect(phases.reduce((n, p) => n + p.lessons.length, 0)).toBe(35);
  });

  it("numbers lessons 1..35 with no gaps or repeats", async () => {
    const def = await buildCourseDefinition();
    const ids = def.snapshot.phases.flatMap((p) => p.lessons.map((l) => l.id));
    expect(ids).toEqual(Array.from({ length: 35 }, (_, i) => i + 1));
  });

  it("gives every lesson a substantial body", async () => {
    const def = await buildCourseDefinition();
    for (const phase of def.snapshot.phases) {
      for (const lesson of phase.lessons) {
        expect(
          lesson.content.length,
          `lesson ${lesson.id} (${lesson.title}) has an empty or stub body`,
        ).toBeGreaterThan(500);
      }
    }
  });

  it("does not hand two lessons the same body", async () => {
    // A section mapping that silently misses turns into "take the whole file",
    // and two lessons then teach identical text.
    const def = await buildCourseDefinition();
    const bodies = new Map<string, number>();
    for (const phase of def.snapshot.phases) {
      for (const lesson of phase.lessons) {
        const key = lesson.content.slice(lesson.content.indexOf("\n\n"));
        const first = bodies.get(key);
        expect(
          first,
          `lessons ${first} and ${lesson.id} share an identical body`,
        ).toBeUndefined();
        bodies.set(key, lesson.id);
      }
    }
  });

  it("keeps volatile fields out of the agent config", async () => {
    const def = await buildCourseDefinition();
    const config = JSON.stringify(def.snapshot.agentConfig);
    // agentConfig becomes layer 2 of the cached prefix. Anything that varies
    // per learner or per turn in here kills the cache for the whole course.
    for (const forbidden of ["currentLesson", "runningExample\":", "learnerId"]) {
      expect(config).not.toContain(forbidden);
    }
  });

  it("ships the publish-time widget with the runtime's required shape", async () => {
    const def = await buildCourseDefinition();
    const widget = def.snapshot.phases[0].lessons[0].widgets?.[0];
    expect(widget).toBeDefined();

    const main = widget!.source["main.ts"]!;
    // Exactly one main.ts, default-exporting the template.
    expect(main).toContain("export default html`");
    // output() is a VM global — importing it would fail at boot.
    expect(main).not.toMatch(/import\s*\{[^}]*\boutput\b/);
    expect(main).toContain("output({");
    // Context is an async pull across the bridge, not a live binding.
    expect(main).toContain("await getContext()");
  });
});
