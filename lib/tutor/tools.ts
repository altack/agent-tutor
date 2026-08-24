/**
 * Tool system (§9.4).
 *
 * `TUTOR_TOOLS` is a module-level constant, sorted by name, serialized in a
 * fixed order, and NEVER assembled per request. Tools render at position 0 of
 * the prompt — ahead of `system` and `messages` — so a per-course tool list
 * means nothing caches across courses, and a conditionally-included tool means
 * nothing caches across turns.
 *
 * If a course needs a capability others do not, gate it INSIDE a stable tool
 * rather than adding one.
 */
import type Anthropic from "@anthropic-ai/sdk";
import {
  findLesson,
  lessonIndex,
  readExercise,
  readLesson,
} from "@/lib/course/snapshot";
import type { CourseSnapshot } from "@/lib/course/types";
import { recordSubmission } from "@/lib/exercises";
import { applyProgress } from "@/lib/progress";
import { graderSandbox, sandboxEnabled } from "@/lib/sandbox";
import type { TutorEvent } from "./events";

/** What a handler is allowed to touch. Narrow on purpose. */
export interface ToolContext {
  sessionId: string;
  learnerId: string;
  courseId: string;
  snapshot: CourseSnapshot;
  /** The learner's current lesson, so a widget asking for `lessonTitle` gets one. */
  currentLesson: number;
  emit: (event: TutorEvent) => void;
}

/**
 * The read-only slice a widget may pull across the host bridge.
 *
 * Shared by the live `emitWidget` path and by rehydration on page load. If
 * these two ever built the context separately they would drift, and a widget
 * would silently see different values after a refresh than it saw when the
 * tutor emitted it.
 *
 * Only declared keys are exposed, and everything here is already visible to the
 * learner it belongs to — no tokens, no identifiers beyond the session's own.
 */
export function buildWidgetContext(
  snapshot: CourseSnapshot,
  currentLesson: number,
  contextKeys: unknown,
): Record<string, unknown> {
  const keys = Array.isArray(contextKeys) ? (contextKeys as string[]) : [];
  const lesson = findLesson(snapshot, currentLesson);
  const available: Record<string, unknown> = {
    courseName: snapshot.metadata.name,
    lessonTitle: lesson?.lesson.title ?? snapshot.metadata.name,
    lessonId: currentLesson,
    phaseTitle: lesson?.phase.title ?? "",
  };
  return Object.fromEntries(
    keys.filter((k) => k in available).map((k) => [k, available[k]]),
  );
}

const TOOL_DEFINITIONS: Anthropic.Tool[] = [
  {
    name: "emitWidget",
    description:
      "Render an interactive Arrow.js widget into the lesson pane. Use when a " +
      "concept is better shown than described — a live signal graph, a state " +
      "diff viewer, a toggle the learner can flip.\n\n" +
      "IMPORTANT: the source runs in a QuickJS VM against a REDUCED " +
      "reimplementation of Arrow, not the published @arrow-js/core package. " +
      "Idiomatic Arrow that the standalone library documents will fail here. " +
      "The available surface is exactly:\n" +
      "- Import ONLY these from '@arrow-js/core': html, reactive, watch, " +
      "component, svg, pick, nextTick, onCleanup.\n" +
      "- There is NO computed(). Derive with a plain function and call it from " +
      "the template: ${() => double()}.\n" +
      "- DO NOT call .key() on an html template. It exists in the standalone " +
      "library but NOT in this runtime, and " +
      "items.map(i => html`...`.key(i.id)) throws 'not a function' at mount. " +
      "Map to plain templates and accept unkeyed reconciliation.\n" +
      "- output({ type, data }) is a VM GLOBAL. Do not import it. It is the " +
      "only outbound channel, so the discriminator lives in the payload: use " +
      "type 'interact' for ongoing use and 'complete' when the learner is done.\n" +
      "- console.log works and is forwarded to the host.\n" +
      "- Session context is an ASYNC PULL, not a live binding: " +
      "import { getContext } from 'host-bridge:tutor' and await it once at " +
      "boot. It will not update afterwards.\n" +
      "- Provide exactly one 'main.ts' whose DEFAULT EXPORT is an html " +
      "template. 'main.css' is optional.\n" +
      "- Never mutate reactive state inside a reactive read. That re-triggers " +
      "the read's own watcher and hangs the VM with no recovery.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string" },
        source: {
          type: "object",
          description:
            "Filename to source text. Must include 'main.ts' (or 'main.js'). " +
            "'main.css' optional.",
          additionalProperties: { type: "string" },
        },
        contextKeys: {
          type: "array",
          items: { type: "string" },
          description:
            "Session context keys this widget needs. Anything not listed is " +
            "withheld from the host bridge.",
        },
      },
      required: ["title", "source", "contextKeys"],
      additionalProperties: false,
    },
  },
  {
    name: "evaluateExercise",
    description:
      "Run the exercise test harness against the learner's code in the " +
      "sandbox. Returns per-test results, stdout and stderr.",
    input_schema: {
      type: "object",
      properties: {
        exerciseId: { type: "string" },
        learnerCode: { type: "string" },
      },
      required: ["exerciseId", "learnerCode"],
      additionalProperties: false,
    },
  },
  {
    name: "readLesson",
    description:
      "Read the full body of a lesson from this session's pinned course " +
      "snapshot. This is the ONLY source of lesson content — never write a " +
      "lesson from memory.",
    input_schema: {
      type: "object",
      properties: { lessonId: { type: "integer" } },
      required: ["lessonId"],
      additionalProperties: false,
    },
  },
  {
    name: "readReference",
    description:
      "List the curriculum index, or read the objectives and exercise brief " +
      "for one lesson without pulling its full body.",
    input_schema: {
      type: "object",
      properties: {
        what: { type: "string", enum: ["curriculum", "lesson_summary"] },
        lessonId: { type: "integer" },
      },
      required: ["what"],
      additionalProperties: false,
    },
  },
  {
    name: "runCode",
    description:
      "Execute a short snippet in the sandbox and return stdout/stderr. For " +
      "demonstrating behaviour, not for grading — use evaluateExercise for that.",
    input_schema: {
      type: "object",
      properties: {
        code: { type: "string" },
        filename: {
          type: "string",
          description: "Defaults to main.ts. Must be a relative path.",
        },
      },
      required: ["code"],
      additionalProperties: false,
    },
  },
  {
    name: "updateProgress",
    description:
      "Record the learner's position and observations. Call after every lesson " +
      "transition. This is the tutor's only write capability.",
    input_schema: {
      type: "object",
      properties: {
        currentLesson: { type: "integer" },
        currentPhase: { type: "integer" },
        completeLesson: { type: "integer" },
        skipLesson: { type: "integer" },
        runningExample: { type: "string" },
        note: { type: "string" },
      },
      required: [],
      additionalProperties: false,
    },
  },
];

/**
 * Sorted once, at module load. The order is part of the cached prefix — tools
 * render at position 0 — so it must not depend on anything that varies between
 * requests.
 */
export const TUTOR_TOOLS: Anthropic.Tool[] = [...TOOL_DEFINITIONS].sort((a, b) =>
  a.name.localeCompare(b.name),
);

type Handler = (
  ctx: ToolContext,
  input: Record<string, unknown>,
) => Promise<string>;

const handlers: Record<string, Handler> = {
  async readLesson(ctx, input) {
    const lessonId = Number(input.lessonId);
    const lesson = await readLesson(ctx.snapshot, lessonId);
    const found = findLesson(ctx.snapshot, lessonId);
    return JSON.stringify({
      id: lesson.id,
      title: lesson.title,
      phase: found?.phase.title ?? null,
      objectives: lesson.objectives,
      estimatedMinutes: lesson.estimatedMinutes,
      content: lesson.content,
      // solutionCode is deliberately absent — it is hidden from the learner and
      // from the tutor's context, so it cannot leak through a paraphrase.
      exercise: lesson.exercise
        ? {
            id: lesson.exercise.id,
            title: lesson.exercise.title,
            instructions: lesson.exercise.instructions,
            starterCode: lesson.exercise.starterCode,
            hints: lesson.exercise.hints,
          }
        : null,
      widgets: (lesson.widgets ?? []).map((w) => ({ id: w.id, title: w.title })),
    });
  },

  async readReference(ctx, input) {
    if (input.what === "curriculum") {
      return JSON.stringify(lessonIndex(ctx.snapshot));
    }
    const found = findLesson(ctx.snapshot, Number(input.lessonId));
    if (!found) return JSON.stringify({ error: "lesson not found" });
    return JSON.stringify({
      id: found.lesson.id,
      title: found.lesson.title,
      phase: found.phase.title,
      objectives: found.lesson.objectives,
      estimatedMinutes: found.lesson.estimatedMinutes,
    });
  },

  async updateProgress(ctx, input) {
    const row = await applyProgress(ctx.learnerId, ctx.courseId, {
      currentLesson: numberOrUndefined(input.currentLesson),
      currentPhase: numberOrUndefined(input.currentPhase),
      completeLesson: numberOrUndefined(input.completeLesson),
      skipLesson: numberOrUndefined(input.skipLesson),
      runningExample: stringOrUndefined(input.runningExample),
      note: stringOrUndefined(input.note),
    });
    ctx.emit({
      type: "progress",
      currentLesson: row.currentLesson,
      currentPhase: row.currentPhase,
    });
    return JSON.stringify({
      currentLesson: row.currentLesson,
      currentPhase: row.currentPhase,
      completed: row.completedLessons.length,
      runningExample: row.runningExample,
    });
  },

  async emitWidget(ctx, input) {
    const source = input.source as Record<string, string> | undefined;
    if (!source || typeof source !== "object") {
      return "source must be an object of filename -> source text";
    }
    if (!source["main.ts"] && !source["main.js"]) {
      return "source must contain exactly one main.ts or main.js whose default export is the template";
    }

    const context = buildWidgetContext(
      ctx.snapshot,
      ctx.currentLesson,
      input.contextKeys,
    );

    ctx.emit({
      type: "widget",
      title: String(input.title ?? "Widget"),
      source,
      context,
    });
    return "Widget sent to the lesson pane. The learner sees it now; their interactions will arrive as observed-interaction turns.";
  },

  async runCode(ctx, input) {
    const filename = stringOrUndefined(input.filename) ?? "main.ts";
    const result = await graderSandbox.grade({
      sessionId: ctx.sessionId,
      files: { [filename]: String(input.code ?? "") },
      harnessImage: harnessImage(ctx.snapshot),
      command: `npx tsx ${filename}`,
      timeoutMs: 20_000,
    });
    return JSON.stringify({
      outcome: result.outcome,
      stdout: truncate(result.stdout),
      stderr: truncate(result.stderr),
      durationMs: result.durationMs,
    });
  },

  async evaluateExercise(ctx, input) {
    const exerciseId = String(input.exerciseId ?? "");
    const exercise = await readExercise(ctx.snapshot, exerciseId);
    const learnerCode = String(input.learnerCode ?? "");

    const result = await graderSandbox.grade({
      sessionId: ctx.sessionId,
      // Learner submission ONLY. The harness ships inside the pinned image, so
      // the model cannot substitute its own tests for the course's.
      files: { "solution.ts": learnerCode },
      harnessImage: harnessImage(ctx.snapshot),
      timeoutMs: Math.min(exercise.timeout || 30_000, 60_000),
    });

    // The pane draws from this; the tutor reads the tool result below. Both get
    // the same grader output, so the prose and the panel cannot disagree.
    ctx.emit({
      type: "exercise_result",
      exerciseId,
      outcome: result.outcome,
      passed: result.outcome === "passed",
      tests: result.tests,
      stdout: truncate(result.stdout),
      stderr: truncate(result.stderr),
      durationMs: result.durationMs,
    });

    // Durable, and deliberately not fatal. A submission that graded is a
    // submission the learner is owed an answer about — losing the audit row is
    // worse than silent, but losing the *result* because the audit row failed
    // would be worse still.
    await recordSubmission({
      learnerId: ctx.learnerId,
      courseId: ctx.courseId,
      exerciseId,
      code: learnerCode,
      passed: result.outcome === "passed",
      testOutput: truncate(result.stdout || result.stderr, 32_000),
      durationMs: result.durationMs,
    }).catch((err) => {
      console.error("[tutor] failed to record submission", err);
    });

    return JSON.stringify({
      outcome: result.outcome,
      tests: result.tests,
      stdout: truncate(result.stdout),
      stderr: truncate(result.stderr),
      durationMs: result.durationMs,
    });
  },
};

function harnessImage(snapshot: CourseSnapshot): string {
  const image = snapshot.runtime.harnessImage ?? process.env.GRADER_IMAGE;
  if (!image) throw new Error("no harness image pinned for this snapshot");
  return image;
}

function truncate(s: string, max = 8_000): string {
  return s.length > max ? `${s.slice(0, max)}\n… (${s.length - max} more chars)` : s;
}

function numberOrUndefined(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function stringOrUndefined(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

/**
 * Run one tool_use block.
 *
 * ALWAYS returns a result, even on failure. A tool_use block fed back into
 * history without a matching tool_result 400s the *next* request — the loop bug
 * the caching spike found by running the loop instead of reasoning about it.
 */
export async function runTool(
  ctx: ToolContext,
  block: Anthropic.ToolUseBlock,
): Promise<Anthropic.ToolResultBlockParam> {
  const handler = handlers[block.name];
  ctx.emit({ type: "tool", name: block.name, phase: "start" });
  try {
    if (!handler) throw new Error(`unknown tool: ${block.name}`);
    const output = await handler(ctx, (block.input ?? {}) as Record<string, unknown>);
    return { type: "tool_result", tool_use_id: block.id, content: output };
  } catch (err) {
    const message =
      !sandboxEnabled && /sandbox unavailable/i.test(String(err))
        ? "The code sandbox is not available in this environment. Explain the answer without running it, and tell the learner execution is offline."
        : String(err);
    return {
      type: "tool_result",
      tool_use_id: block.id,
      content: message,
      is_error: true,
    };
  } finally {
    ctx.emit({ type: "tool", name: block.name, phase: "end" });
  }
}
