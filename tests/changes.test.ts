import { describe, expect, it } from "vitest";
import {
  carryChecks,
  carryProgress,
  composeLinks,
  describeChanges,
  lessonDigest,
  linkByTitle,
  type LessonBrief,
} from "@/lib/course/changes";

/**
 * A learner moved to a newer version keeps their progress only through these
 * rules, so they are pinned here: a lesson counts as done only when every
 * lesson it came from was done and it adds nothing new.
 */

const brief = (id: number, title: string, digest = `d${id}`): LessonBrief => ({ id, title, objectives: [], digest });

describe("linkByTitle", () => {
  it("keeps a lesson whose text changed, and calls an unmatched one new", () => {
    const prev = [brief(1, "Loops"), brief(2, "Tools"), brief(3, "Memory")];
    const next = [brief(1, "Loops", "x"), brief(2, "Tools"), brief(3, "Evals")];
    expect(linkByTitle(prev, next)).toEqual([
      { to: 1, from: [1], newMaterial: false },
      { to: 2, from: [2], newMaterial: false },
      { to: 3, from: [], newMaterial: true },
    ]);
  });

  it("follows a lesson that moved, ignoring case and punctuation", () => {
    const prev = [brief(1, "Intro"), brief(2, "Agents: model + tools")];
    const next = [brief(1, "Intro"), brief(2, "Setup"), brief(3, "agents model tools")];
    expect(linkByTitle(prev, next).map((k) => k.from)).toEqual([[1], [], [2]]);
  });
});

describe("describeChanges", () => {
  it("lists new, removed and changed lessons, and drops links to lessons that never existed", () => {
    const prev = [brief(1, "A"), brief(2, "B"), brief(3, "C")];
    const next = [brief(1, "A"), brief(2, "B2", "new text"), brief(3, "D")];
    const c = describeChanges({
      from: "1.0.0",
      kind: "rebuild",
      prev,
      next,
      links: [
        { to: 1, from: [1], newMaterial: false },
        { to: 2, from: [2, 99], newMaterial: false },
      ],
      summary: "  Two new ideas.  ",
    });
    expect(c.summary).toBe("Two new ideas.");
    expect(c.added).toEqual([{ id: 3, title: "D" }]);
    expect(c.removed).toEqual([{ id: 3, title: "C" }]);
    expect(c.changed).toEqual([{ id: 2, title: "B2" }]);
    expect(c.links[1]).toEqual({ to: 2, from: [2], newMaterial: false });
    expect(c.links[2]).toEqual({ to: 3, from: [], newMaterial: true });
  });

  it("finds nothing to say when only audio changed", () => {
    const prev = [brief(1, "A"), brief(2, "B")];
    const c = describeChanges({ from: "1.0.0", kind: "update", prev, next: prev, links: linkByTitle(prev, prev) });
    expect([c.added, c.removed, c.changed]).toEqual([[], [], []]);
  });

  it("digests what the learner reads, not the narration", () => {
    const lesson = { content: "# A", objectives: ["o"], exercise: undefined };
    expect(lessonDigest(lesson)).toBe(lessonDigest({ ...lesson }));
    expect(lessonDigest(lesson)).not.toBe(lessonDigest({ ...lesson, content: "# B" }));
  });
});

describe("composeLinks", () => {
  it("follows lessons through two versions, and marks one drawing on a lesson added between as new material", () => {
    const aToB = [
      { to: 1, from: [1], newMaterial: false },
      { to: 2, from: [], newMaterial: true },
      { to: 3, from: [2, 3], newMaterial: false },
    ];
    const bToC = [
      { to: 1, from: [1], newMaterial: false },
      { to: 2, from: [2], newMaterial: false },
      { to: 3, from: [3], newMaterial: false },
      { to: 4, from: [1, 3], newMaterial: true },
    ];
    expect(composeLinks(aToB, bToC)).toEqual([
      { to: 1, from: [1], newMaterial: false },
      { to: 2, from: [], newMaterial: true },
      { to: 3, from: [2, 3], newMaterial: false },
      { to: 4, from: [1, 2, 3], newMaterial: true },
    ]);
  });
});

describe("carryProgress", () => {
  const links = [
    { to: 1, from: [1], newMaterial: false },
    { to: 2, from: [2, 3], newMaterial: false }, // two old lessons merged
    { to: 3, from: [4], newMaterial: true }, // grew new material
    { to: 4, from: [], newMaterial: true }, // new
    { to: 5, from: [5], newMaterial: false },
  ];
  const order = [1, 2, 3, 4, 5];

  it("marks done only what was fully done and adds nothing new", () => {
    const p = carryProgress({ currentLesson: 5, completedLessons: [1, 2, 4], skippedLessons: [] }, links, order);
    // 2 needs old 2 and 3; 3 grew; 4 is new.
    expect(p.completedLessons).toEqual([1]);
    expect(p.currentLesson).toBe(5);
  });

  it("keeps the learner where they were, or takes them to the first lesson not done", () => {
    const merged = carryProgress({ currentLesson: 3, completedLessons: [1, 2, 3], skippedLessons: [] }, links, order);
    expect(merged.completedLessons).toEqual([1, 2]);
    // Old 3 is in new 2, which is now done: on to the first unfinished lesson.
    expect(merged.currentLesson).toBe(3);

    const gone = carryProgress({ currentLesson: 9, completedLessons: [], skippedLessons: [] }, links, order);
    expect(gone.currentLesson).toBe(1);
  });

  it("carries skipped lessons by the same rule, never as done", () => {
    const p = carryProgress({ currentLesson: 1, completedLessons: [], skippedLessons: [5] }, links, order);
    expect(p.skippedLessons).toEqual([5]);
    expect(p.completedLessons).toEqual([]);
  });
});

describe("carryChecks", () => {
  it("moves a check with a lesson that became one lesson and adds nothing new, and drops the rest", () => {
    const links = [
      { to: 2, from: [1], newMaterial: false }, // renumbered
      { to: 3, from: [2, 3], newMaterial: false }, // merged
      { to: 4, from: [4], newMaterial: true }, // grew new material
      { to: 5, from: [5], newMaterial: false }, // split in two
      { to: 6, from: [5], newMaterial: false },
    ];
    const rows = [1, 2, 3, 4, 5].map((lessonId) => ({ lessonId, checkId: `c${lessonId}` }));
    expect(carryChecks(rows, links)).toEqual([{ lessonId: 2, checkId: "c1" }]);
  });
});
