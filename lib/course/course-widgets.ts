/**
 * Course widgets: the builder writes a small interactive check into a lesson,
 * once, and it ships frozen in the snapshot.
 *
 * The tutor writes widgets too, live and billed per turn. These cost nothing
 * to show: the learner meets them in the reading pane, where `:::widget <id>`
 * places them, and their answers stay on the page unless the learner chooses
 * to talk them over with the tutor.
 *
 * Each is written against the same recipes and base sheet as the tutor's
 * (lib/tutor/recipes.ts, lib/widgets/theme.ts), checked by the same validator
 * (lib/widgets/validate.ts), and given one repair when it fails. One that
 * still fails is left out: a lesson without its check reads fine, and one
 * with a broken island does not.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { Lesson, WidgetDef } from "./types";
import { callTool, mapLimit } from "./tool-call";
import { renderRecipes } from "../tutor/recipes";
import { widgetProblems, widgetSyntaxError } from "../widgets/validate";

const WIDGET_MODEL = process.env.BUILDER_WRITE_MODEL ?? "claude-opus-5-5";
const WIDGET_CONCURRENCY = 4;

export interface WidgetBrief {
  /** What the learner does and what it checks, from the planner. */
  idea: string;
}

const WIDGET_TOOL: Anthropic.Tool = {
  name: "submitWidget",
  description: "Return the lesson's interactive check. Call this exactly once.",
  input_schema: {
    type: "object",
    properties: {
      title: { type: "string", description: "Two to five words, shown above the widget: 'Predict the output'." },
      afterHeading: {
        type: "string",
        description:
          "The exact text of the lesson's ## heading whose section the widget ends. Pick the " +
          "section that has just taught what the widget checks.",
      },
      source: {
        type: "string",
        description: "main.ts: the whole widget, adapted from one recipe. No main.css.",
      },
    },
    required: ["title", "afterHeading", "source"],
    additionalProperties: false,
  },
};

const SYSTEM = [
  "You write the interactive checks inside the lessons of an AgentTutor course: small widgets",
  "the learner meets in the reading pane, right after the section that taught the idea.",
  "",
  "What makes a good check:",
  "- It asks the learner to DO something with the idea: predict an output, pick the right",
  "  call, sort cases, spot the bug, order steps. Three to five rounds, never one.",
  "- Every item comes from this lesson's own content and code; nothing it did not teach.",
  "- Feedback after each answer is one kind sentence of why, in a mentor's voice: right",
  "  answers get a specific nod, wrong ones get the reason without blame.",
  "- It ends with a short summary of how it went and calls output({ type: 'complete', data })",
  "  with the score; each committed answer calls output({ type: 'answer', data }) with what was",
  "  asked and what the learner picked. Nothing is sent to anyone until the learner chooses.",
  "- Code the learner reads is coloured with highlight() from 'host-bridge:tutor', in a pre.",
  "",
  "How to write it: adapt the recipe that fits, keeping its structure, its imports and its",
  "classes; change the content. Only the base sheet's classes, no <style>, no main.css, no",
  "literal colours, no inline style beyond a width or a --i stagger. Nothing outside the VM:",
  "no fetch, no eval, imports only from '@arrow-js/core' and 'host-bridge:tutor'.",
  "",
  renderRecipes(),
].join("\n");

/** Where `:::widget id` goes: the end of the named section, before the next `##`. */
export function placeWidget(content: string, afterHeading: string, id: string): string {
  const block = `:::widget ${id}\n:::`;
  const lines = content.split("\n");
  const norm = (s: string) => s.replace(/^#+\s*/, "").replace(/[*_`]/g, "").trim().toLowerCase();
  const want = norm(afterHeading);
  let start = lines.findIndex((l) => /^##\s/.test(l) && norm(l) === want);
  if (start < 0) start = lines.findIndex((l) => /^##\s/.test(l) && norm(l).includes(want.slice(0, 24)));
  // No match: before the recap, which is the end of the teaching.
  let end = -1;
  if (start >= 0) {
    end = lines.findIndex((l, i) => i > start && /^##\s/.test(l));
  }
  if (end < 0) {
    const recap = lines.findIndex((l) => /^:::\s*recap\b/.test(l));
    end = recap >= 0 && recap > start ? recap : lines.length;
  }
  // The recap can sit inside the last section: stop before it there too.
  const recap = lines.findIndex((l, i) => i > start && i < end && /^:::\s*recap\b/.test(l));
  if (recap >= 0) end = recap;
  while (end > 0 && lines[end - 1]!.trim() === "") end--;
  return [...lines.slice(0, end), "", block, "", ...lines.slice(end)].join("\n").replace(/\n{3,}/g, "\n\n");
}

async function problemsOf(source: string): Promise<string[]> {
  const syntax = await widgetSyntaxError(source);
  return [...(syntax ? [`it does not parse: ${syntax}`] : []), ...widgetProblems(source, { strict: true })];
}

async function writeWidget(
  lesson: Lesson,
  brief: WidgetBrief,
  courseName: string,
  log: (line: string) => void,
): Promise<{ widget: WidgetDef; afterHeading: string } | null> {
  const prompt = [
    `Course: ${courseName}`,
    `Lesson ${lesson.id}: ${lesson.title}`,
    `The check the plan asks for: ${brief.idea}`,
    "",
    "The lesson, as the learner reads it:",
    "<lesson>",
    lesson.content,
    "</lesson>",
  ].join("\n");

  let out = await callTool({ model: WIDGET_MODEL, maxTokens: 32_000, tool: WIDGET_TOOL, system: SYSTEM, prompt });
  let source = String(out.source ?? "");
  let problems = await problemsOf(source);
  if (problems.length) {
    log(`  widget for lesson ${lesson.id}: ${problems.length} problem(s), repairing (${problems[0]})`);
    out = await callTool({
      model: WIDGET_MODEL,
      maxTokens: 32_000,
      tool: WIDGET_TOOL,
      system: SYSTEM,
      prompt:
        `${prompt}\n\nYour first version, below, breaks these rules:\n` +
        problems.map((p) => `- ${p}`).join("\n") +
        `\n\nReturn it fixed, the whole source.\n\n\`\`\`ts\n${source}\n\`\`\``,
    });
    source = String(out.source ?? "");
    problems = await problemsOf(source);
  }
  if (problems.length) {
    log(`  widget for lesson ${lesson.id}: left out, still broken (${problems.join("; ").slice(0, 240)})`);
    return null;
  }
  return {
    widget: {
      id: `l${lesson.id}-check`,
      title: String(out.title ?? "Check yourself").slice(0, 60),
      source: { "main.ts": source },
    },
    afterHeading: String(out.afterHeading ?? ""),
  };
}

/**
 * Write and place a check in each lesson that has a brief. Mutates the
 * lessons: adds the widget and its `:::widget` placeholder.
 */
export async function writeCourseWidgets(input: {
  courseName: string;
  items: { lesson: Lesson; brief: WidgetBrief }[];
  limit: number;
  log: (line: string) => void;
}): Promise<number> {
  const picked = input.items.slice(0, Math.max(0, input.limit));
  if (picked.length === 0) return 0;
  input.log(
    `widgets: writing ${picked.length}${input.items.length > picked.length ? ` of ${input.items.length} suggested` : ""}, ${WIDGET_CONCURRENCY} at a time`,
  );
  let placed = 0;
  await mapLimit(picked, WIDGET_CONCURRENCY, async ({ lesson, brief }) => {
    try {
      const made = await writeWidget(lesson, brief, input.courseName, input.log);
      if (!made) return;
      lesson.widgets = [...(lesson.widgets ?? []).filter((w) => w.id !== made.widget.id), made.widget];
      lesson.content = placeWidget(lesson.content, made.afterHeading, made.widget.id);
      placed++;
      input.log(`  widget for lesson ${lesson.id}: "${made.widget.title}" after "${made.afterHeading}"`);
    } catch (err) {
      input.log(`  widget for lesson ${lesson.id}: failed (${err instanceof Error ? err.message : String(err)})`);
    }
  });
  return placed;
}
