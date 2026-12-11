/**
 * The blocks of a lesson body, numbered the way the reading pane draws them.
 *
 * A narration segment says which block it talks about by number, and the
 * player marks that block while it plays. Both sides must count the same
 * way, so both call this: the builder when it hands the lesson to the script
 * writer, the reader when it maps a number back to an element.
 *
 * The count follows what `marked` renders at the top level of the prose: one
 * element per heading, paragraph, code block, list, quote, table or rule, and
 * one per lesson block (lib/markdown/lesson-markdown.ts).
 * Blank space and link definitions render nothing and are not counted. Raw
 * HTML can render any number of elements, so the reader checks the count and
 * does without the highlight when it does not match, rather than mark the
 * wrong paragraph.
 */
import type { Token } from "marked";
import { lessonTokens, type DirectiveToken } from "@/lib/markdown/lesson-markdown";
import { stripRedundantTitle } from "./lesson-body";

export type BlockKind =
  | "heading" | "paragraph" | "code" | "list" | "quote" | "table" | "rule" | "html"
  | "callout" | "cards" | "steps" | "tabs" | "recap" | "widget" | "figure" | "other";

export interface LessonBlock {
  index: number;
  kind: BlockKind;
  /** The block's markdown, as written. */
  text: string;
}

const KINDS: Record<string, BlockKind> = {
  heading: "heading",
  paragraph: "paragraph",
  text: "paragraph",
  code: "code",
  list: "list",
  blockquote: "quote",
  table: "table",
  hr: "rule",
  html: "html",
  callout: "callout",
};

function kindOf(t: Token): BlockKind {
  if (t.type === "directive") return (t as unknown as DirectiveToken).name;
  return KINDS[t.type] ?? "other";
}

/** The body the reader shows: the same title stripping `fetchLesson` applies. */
export function readerBody(content: string, title: string): string {
  return stripRedundantTitle(content, title);
}

export function lessonBlocks(content: string, title: string): LessonBlock[] {
  return lessonTokens(readerBody(content, title)).map((t, index) => ({
    index,
    kind: kindOf(t),
    text: t.raw.trim(),
  }));
}
