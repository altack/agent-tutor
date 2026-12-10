import { describe, expect, it } from "vitest";
import { narrationSections, segmentFrom } from "@/lib/course/narration-sections";
import type { LessonBlock } from "@/lib/course/narration-blocks";

const b = (index: number, kind: LessonBlock["kind"], text = ""): LessonBlock => ({ index, kind, text });

describe("narration sections", () => {
  const blocks = [
    b(0, "paragraph", "Intro."),
    b(1, "heading", "## Your first signal"),
    b(2, "code", "```ts\n```"),
    b(3, "paragraph", "Explained."),
    b(4, "heading", "### A detail"),
    b(5, "heading", "## Deriving state with `computed()`"),
    b(6, "paragraph", "More."),
    b(7, "heading", "## Not narrated"),
    b(8, "recap", ":::recap"),
  ];
  const segments = [
    { block: 0, start: 0 },
    { block: 1, start: 6 },
    { block: 3, start: 14 },
    { block: 6, start: 40 },
  ];

  it("lists the opening and each narrated ## section, with where its narration starts", () => {
    expect(narrationSections(blocks, segments)).toEqual([
      { title: "Opening", start: 0, block: 0 },
      { title: "Your first signal", start: 6, block: 1 },
      { title: "Deriving state with computed()", start: 40, block: 5 },
    ]);
  });

  it("falls back to ### headings and has no opening when the first heading is read first", () => {
    const flat = [b(0, "heading", "### One"), b(1, "paragraph"), b(2, "heading", "### Two"), b(3, "paragraph")];
    expect(narrationSections(flat, [{ block: 0, start: 0 }, { block: 3, start: 9 }])).toEqual([
      { title: "One", start: 0, block: 0 },
      { title: "Two", start: 9, block: 2 },
    ]);
  });

  it("starts from a picked block at the first segment about it or after it", () => {
    expect(segmentFrom(segments, 2)).toBe(2);
    expect(segmentFrom(segments, 3)).toBe(2);
    expect(segmentFrom(segments, 0)).toBe(0);
    expect(segmentFrom(segments, 8)).toBe(-1);
  });
});
