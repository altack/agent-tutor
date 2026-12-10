import { describe, expect, it } from "vitest";
import { lessonBlocks } from "@/lib/course/narration-blocks";
import { lessonTokens, placedWidgets, renderLessonMarkdown } from "@/lib/markdown/lesson-markdown";

const VOID = new Set(["br", "hr", "img", "input", "meta", "link", "wbr", "col", "source"]);

/** The top-level elements of an HTML fragment, by tag name, in order. */
function topLevel(html: string): string[] {
  const out: string[] = [];
  let depth = 0;
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)[^>]*?(\/?)>/g)) {
    const [, close, tag, selfClose] = m;
    const name = tag!.toLowerCase();
    if (close) {
      depth--;
      continue;
    }
    if (depth === 0) out.push(name);
    if (!VOID.has(name) && !selfClose) depth++;
  }
  return out;
}

const LESSON = [
  "Signals hold a value you can read and set.",
  "",
  "```ts",
  "const count = signal(0);",
  "```",
  "",
  "> [!TIP]",
  "> Read a signal by calling it: `count()`.",
  "",
  "## Three kinds",
  "",
  ":::cards",
  "### signal",
  "State you write.",
  "### computed",
  "A value derived from others.",
  "### effect",
  "Something that happens because state changed.",
  ":::",
  "",
  ":::steps",
  "1. Create the signal.",
  "2. Read it in the template.",
  "3. Set it from an event.",
  ":::",
  "",
  ":::widget l1-check",
  ":::",
  "",
  ":::tabs",
  "### Before",
  "```ts",
  "let count = 0;",
  "```",
  "### After",
  "```ts",
  "const count = signal(0);",
  "```",
  ":::",
  "",
  "> [!WARNING] The classic mistake",
  "> Mutating an array in place does not notify anyone.",
  "",
  ":::recap",
  "- Create a signal",
  "- Derive with computed",
  ":::",
].join("\n");

describe("lesson markdown", () => {
  it("draws every lesson block as one top-level element, as narration counts them", () => {
    const html = renderLessonMarkdown(LESSON);
    const tags = topLevel(html);
    expect(tags).toHaveLength(lessonTokens(LESSON).length);
    expect(lessonBlocks(LESSON, "Signals").map((b) => b.kind)).toEqual([
      "paragraph", "code", "callout", "heading", "cards", "steps", "widget", "tabs", "callout", "recap",
    ]);
  });

  it("titles callouts, and takes a title from the marker line", () => {
    const html = renderLessonMarkdown(LESSON);
    expect(html).toContain('<div class="md-callout md-callout-tip" role="note"><p class="md-callout-title">Tip</p>');
    expect(html).toContain('<p class="md-callout-title">The classic mistake</p>');
    expect(html).not.toContain("[!TIP]");
  });

  it("cuts cards and tabs at their headings, and numbers steps", () => {
    const html = renderLessonMarkdown(LESSON);
    expect(html.match(/class="md-card"/g)).toHaveLength(3);
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html).toContain('data-tab="0" aria-selected="true">Before</button>');
    expect(html).toContain('<div class="md-tab-panel" role="tabpanel" data-panel="1">');
    expect(html.match(/class="md-step-n"/g)).toHaveLength(3);
    expect(html).toContain('<p class="md-recap-title">What you can do now</p>');
  });

  it("places widgets by id and refuses ids that are not plain", () => {
    expect(placedWidgets(LESSON)).toEqual(["l1-check"]);
    expect(renderLessonMarkdown(':::widget "><img src=x onerror=alert(1)>\n:::')).toBe(
      '<div class="md-widget" data-widget=""></div>\n',
    );
  });

  it("leaves an unknown directive as text, and colours code", () => {
    expect(renderLessonMarkdown(":::spoiler\nhidden\n:::")).toContain("<p>:::spoiler");
    expect(renderLessonMarkdown("```ts\nconst a = 1;\n```")).toContain('<span class="tk-kw">const</span>');
  });

  it("keeps a plain blockquote a blockquote", () => {
    expect(topLevel(renderLessonMarkdown("> just a quote"))).toEqual(["blockquote"]);
  });
});
