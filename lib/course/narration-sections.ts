/**
 * Where to start the narration from: a section of the lesson, or a block the
 * learner picked in the text.
 *
 * A narration segment talks about one block of the body (narration-blocks.ts),
 * so a section starts where the first segment at or after its heading starts.
 * Pure, so the player and the tests share it.
 */
import type { LessonBlock } from "./narration-blocks";

export interface NarrationSection {
  title: string;
  /** Seconds into the recording. */
  start: number;
  /** The heading's block, or the first narrated block for the opening. */
  block: number;
}

type Segment = { block: number; start: number };

/** The first segment that talks about `block` or anything after it, or -1. */
export function segmentFrom(segments: readonly Segment[], block: number): number {
  return segments.findIndex((s) => s.block >= block);
}

/**
 * The lesson's sections in reading order, each with the time its narration
 * starts. Sections are the `##` headings (`###` in a lesson without any), the
 * same ones the reader turns into slides. What is read before the first
 * heading is "Opening". A section the narration says nothing about is left
 * out: there is nowhere in the recording to send the learner.
 */
export function narrationSections(blocks: readonly LessonBlock[], segments: readonly Segment[]): NarrationSection[] {
  const level = blocks.some((b) => b.kind === "heading" && /^##\s/.test(b.text)) ? "##" : "###";
  const heads = blocks.filter((b) => b.kind === "heading" && b.text.startsWith(`${level} `));
  const out: NarrationSection[] = [];
  const first = segments[0];
  if (first && (heads.length === 0 || first.block < heads[0]!.index)) {
    out.push({ title: "Opening", start: first.start, block: first.block });
  }
  heads.forEach((h, n) => {
    const end = heads[n + 1]?.index ?? Number.POSITIVE_INFINITY;
    const seg = segments.find((s) => s.block >= h.index && s.block < end);
    if (seg) out.push({ title: headingText(h.text), start: seg.start, block: h.index });
  });
  return out;
}

/** `## Deriving state with \`computed()\`` as the reader shows it. */
function headingText(markdown: string): string {
  return markdown
    .replace(/^#+\s*/, "")
    .replace(/\s+#+\s*$/, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .trim();
}
