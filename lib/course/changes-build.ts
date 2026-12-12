/**
 * Recording a version's changes, in the builder (see ./changes).
 *
 * An update keeps its lessons, so they are matched by title and nothing is
 * asked of a model. A rebuild may re-plan the course: the model is shown both
 * lesson lists and maps each new lesson to the old ones that taught the same
 * material, and writes the learner a sentence on what is new. If that call
 * fails, the lessons are matched by title instead, so a lesson it could not
 * place shows as new: never a publish lost over a changelog.
 */
import type Anthropic from "@anthropic-ai/sdk";
import {
  briefLessons,
  describeChanges,
  linkByTitle,
  type LessonBrief,
  type LessonLink,
  type VersionChanges,
} from "./changes";
import { loadSnapshot, readLesson } from "./snapshot";
import { callTool } from "./tool-call";
import type { Lesson } from "./types";

const MODEL = process.env.BUILDER_MODEL ?? "claude-opus-5-5";

/** The lessons of a published version, read from its directory. */
export async function briefVersion(courseId: string, version: string): Promise<LessonBrief[]> {
  const snapshot = await loadSnapshot(courseId, version);
  const phases: { lessons: Lesson[] }[] = [];
  for (const phase of snapshot.phases) {
    phases.push({ lessons: await Promise.all(phase.lessons.map((l) => readLesson(snapshot, l.id))) });
  }
  return briefLessons(phases);
}

export async function describeUpdate(
  from: string,
  prev: LessonBrief[],
  next: LessonBrief[],
): Promise<VersionChanges> {
  return describeChanges({ from, kind: "update", prev, next, links: linkByTitle(prev, next) });
}

const MAP_TOOL: Anthropic.Tool = {
  name: "mapLessons",
  description: "How the new version's lessons relate to the old version's, and what is new for a learner.",
  input_schema: {
    type: "object",
    properties: {
      summary: {
        type: "string",
        description:
          "One or two sentences, at most 50 words, telling a learner who studied the old version what " +
          "is new or different. Plain words; no lesson numbers.",
      },
      lessons: {
        type: "array",
        description: "One entry for every lesson of the new version.",
        items: {
          type: "object",
          properties: {
            id: { type: "integer", description: "The new lesson's id." },
            from: {
              type: "array",
              items: { type: "integer" },
              description: "Ids of old lessons that taught the same material. Empty if none did.",
            },
            newMaterial: {
              type: "boolean",
              description: "True if it also teaches something none of those old lessons taught.",
            },
          },
          required: ["id", "from", "newMaterial"],
          additionalProperties: false,
        },
      },
    },
    required: ["summary", "lessons"],
    additionalProperties: false,
  },
};

const list = (lessons: LessonBrief[]) =>
  lessons
    .map((l) => `${l.id}. ${l.title}${l.objectives.length ? `\n   - ${l.objectives.join("\n   - ")}` : ""}`)
    .join("\n");

export async function describeRebuild(
  from: string,
  prev: LessonBrief[],
  next: LessonBrief[],
  log: (line: string) => void,
): Promise<VersionChanges> {
  let links: LessonLink[];
  let summary: string | null = null;
  try {
    const out = await callTool({
      model: MODEL,
      maxTokens: 16_000,
      tool: MAP_TOOL,
      system: [
        "A course has been rebuilt. Learners part-way through the old version move to the new one,",
        "and their progress moves with them through your map, so be strict: an old lesson belongs in",
        "a new lesson's `from` only if the new lesson teaches what it taught. A learner who finished",
        "every `from` lesson is shown the new lesson as done unless `newMaterial` is true, so set",
        "`newMaterial` whenever the new lesson teaches something they would miss.",
      ].join("\n"),
      prompt: `Old version (${from}):\n${list(prev)}\n\nNew version:\n${list(next)}`,
    });
    const raw = Array.isArray(out.lessons) ? out.lessons : [];
    links = raw.flatMap((r) => {
      const v = r as { id?: unknown; from?: unknown; newMaterial?: unknown };
      if (!Number.isInteger(v.id)) return [];
      const ids = Array.isArray(v.from) ? v.from.filter((n): n is number => Number.isInteger(n)) : [];
      return [{ to: v.id as number, from: ids, newMaterial: v.newMaterial === true }];
    });
    summary = typeof out.summary === "string" ? out.summary.slice(0, 600) : null;
  } catch (err) {
    log(`changes: lessons matched by title (${err instanceof Error ? err.message.slice(0, 160) : "the map failed"})`);
    links = linkByTitle(prev, next);
  }
  const changes = describeChanges({ from, kind: "rebuild", prev, next, links, summary });
  log(
    `changes from v${from}: ${changes.added.length} new, ${changes.removed.length} removed, ` +
      `${changes.links.filter((k) => k.from.length && !k.newMaterial).length} carried over`,
  );
  return changes;
}
