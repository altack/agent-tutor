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
import { buildWidgetContext } from "@/lib/course/widget-context";
import { PASSAGE_MAX_CHARS, containsPassage } from "@/lib/course/passage";
import { recordSubmission } from "@/lib/exercises";
import { applyProgress } from "@/lib/progress";
import { graderSandbox, sandboxEnabled } from "@/lib/sandbox";
import { gradeFiles, runCommand } from "@/lib/sandbox/harness";
import { renderRecipes } from "./recipes";
import type { TutorEvent } from "./events";

export { buildWidgetContext };

/** What a handler is allowed to touch. Narrow on purpose. */
export interface ToolContext {
  sessionId: string;
  learnerId: string;
  courseId: string;
  snapshot: CourseSnapshot;
  /** The learner's current lesson: where progress says the tutor is teaching. */
  currentLesson: number;
  /**
   * The lesson on the learner's screen. Usually `currentLesson`; not when they
   * browsed elsewhere or submitted another lesson's exercise. A widget is
   * written for, built against and shown over this one.
   */
  viewingLesson: number;
  emit: (event: TutorEvent) => void;
}

const TOOL_DEFINITIONS: Anthropic.Tool[] = [
  {
    name: "emitWidget",
    description:
      "Write an interactive widget and render it into the lesson pane — your " +
      "source, authored now, for this learner. This is the platform's main " +
      "teaching surface, and it does two distinct jobs. It is not how you " +
      "answer a question: a question, a definition or 'explain it another " +
      "way' gets words in the chat.\n\n" +
      "SHOW something with MOVING PARTS: a value that updates, a derived value " +
      "that only recomputes sometimes, a diff between two states, an order of " +
      "operations, a toggle that changes behaviour. Prefer building one over " +
      "describing such a thing in prose.\n\n" +
      "ASK the learner something and take their answer here rather than in the " +
      "chat: a multiple-choice check, 'predict what this prints before you run " +
      "it', order these steps, fill the blank, which of these three would you " +
      "reach for. This is the natural way to check what landed after a concept — " +
      "they answer next to the thing being asked about, and you get a " +
      "structured answer instead of a paragraph to interpret. Use `slot` to " +
      "put the widget in the exercise panel when the question is about the " +
      "exercise.\n\n" +
      "Prose and a code block are right for syntax, a definition, or a " +
      "one-shot example. They cannot show behaviour over time and they cannot " +
      "take an answer. When the point of a concept is what HAPPENS, or when " +
      "you want to know whether it landed, build it.\n\n" +
      "Call readReference({what:'widget_recipes'}) for worked, tested source " +
      "for six shapes: a multiple-choice check, a before/after comparison, a " +
      "stepper with Play, a live demo with a driveable input, rounds of " +
      "sorting cases into kinds, and an SVG diagram driven hop by hop. Start " +
      "from one rather than from memory. It also lists the themed classes " +
      "every widget gets for free (answer options with correct and wrong " +
      "states, feedback, progress, buckets, bars, timelines, six category " +
      "hues, SVG nodes and edges, motion), so a widget looks finished in both " +
      "themes without CSS of its own. Compose them; do not restyle the " +
      "controls, and never use literal colours.\n\n" +
      "RUNTIME SURFACE. The source runs in a QuickJS VM against a REDUCED " +
      "reimplementation of Arrow, not the published @arrow-js/core package. " +
      "Idiomatic Arrow that the standalone library documents will fail here, " +
      "so write against this list and nothing else. It provides exactly:\n" +
      "- Import ONLY these from '@arrow-js/core': html, reactive, watch, " +
      "component, svg, pick, nextTick, onCleanup.\n" +
      "- There is NO computed(), and reactive(() => ...) throws. Derive with a " +
      "plain function and call it from the template: ${() => double()}.\n" +
      "- DO NOT call .key() on an html template. It exists in the standalone " +
      "library but NOT in this runtime, and " +
      "items.map(i => html`...`.key(i.id)) throws 'not a function' at mount. " +
      "Map to plain templates and accept unkeyed reconciliation.\n" +
      "- Attributes can be reactive: class=\"${() => s.on ? 'node active' : " +
      "'node'}\", style=\"${() => `transform: translateX(${s.x}px)`}\", an SVG " +
      "d= or cx=. Prefer that to re-rendering an element: the element stays, " +
      "so CSS transitions animate the change.\n" +
      "- Motion: setTimeout and setInterval work and are cleared on unmount " +
      "(there is no requestAnimationFrame). Autoplay a stepper, reveal in " +
      "sequence, run a small simulation. CSS transitions and @keyframes work.\n" +
      "- SVG: put the shapes inside html`<svg viewBox=...>` and build any " +
      "fragment that goes inside an <svg> with svg``, not html``. Markers, " +
      "defs, gradients, clipPath and filters work.\n" +
      "- Not available: <script>, <iframe>, <form> (renders as a div; handle " +
      "the button's @click), inline on*= handlers, external images (use inline " +
      "SVG or a data: URI), fetch, Intl/toLocaleString, .json files.\n" +
      "- output({ type, data }) is a VM GLOBAL. Do not import it. It is the " +
      "only outbound channel, so the discriminator lives in the payload:\n" +
      "    type 'answer'   — the learner answered. Send " +
      "{type:'answer', data:{prompt, answer}} where `prompt` is the question " +
      "you asked and `answer` is what they chose. This ALWAYS reaches you, as " +
      "a turn attributed to the learner, and you should reply to it the way " +
      "you would reply to them typing it. Send it once, when they commit — not " +
      "on every keystroke.\n" +
      "    type 'interact' — ongoing use: a drag, a hover, an intermediate " +
      "state. This does NOT interrupt you and does NOT produce a turn. The " +
      "most recent one is delivered as context alongside the next answer, so " +
      "use it for how they got there, never for something you need a reply to.\n" +
      "    type 'complete' — the widget is finished with. Produces a turn.\n" +
      "  Keep `data` shallow: anything nested three levels deep arrives as " +
      "'[object Object]'. Send the answer as a string or number.\n" +
      "- Events: any event that bubbles works — @click, @input, @change, " +
      "@keydown, @pointerdown/@pointermove/@pointerup, @wheel, @focusin. The " +
      "handler gets a plain object: value, checked, key, clientX, clientY, " +
      "button, the modifier keys, and target {tagName, id, value, checked}. " +
      "Events that do not bubble never fire: use @focusin/@focusout, not " +
      "@focus/@blur, and @pointerover/@pointerout, not @mouseenter. " +
      "e.preventDefault() throws; do not call it.\n" +
      "- console.log goes nowhere. Show state in the widget instead.\n" +
      "- Session context is an ASYNC PULL: import { getContext } from " +
      "'host-bridge:tutor' and await it. Each call returns the current " +
      "values.\n" +
      "- Code the learner reads is coloured, never plain: import { highlight } " +
      "from 'host-bridge:tutor'; await highlight(code, 'ts') returns lines of " +
      "[kind, text] tokens to draw as <span class=\"tk-${kind}\">, one " +
      "<span class=\"line\"> per line inside <pre><code>. Keep the code's real " +
      "line breaks and indentation.\n" +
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
            "withheld from the host bridge. Available: courseName, " +
            "lessonTitle, lessonId, phaseTitle, exerciseId, exerciseTitle.",
        },
        slot: {
          type: "string",
          enum: ["reader", "exercise"],
          description:
            "Where it mounts. 'reader' (default) is above the lesson prose. " +
            "'exercise' puts it inside the exercise panel, under the " +
            "instructions — use that when the widget is about the exercise the " +
            "learner is working on, so they answer beside the editor rather " +
            "than scrolling away from it.",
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
      "List the curriculum index, read the objectives and exercise brief for " +
      "one lesson without pulling its full body, or fetch 'widget_recipes' — " +
      "worked, tested widget source for this runtime to adapt rather than " +
      "writing one from memory.",
    input_schema: {
      type: "object",
      properties: {
        what: {
          type: "string",
          enum: ["curriculum", "lesson_summary", "widget_recipes"],
        },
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
    name: "showPassage",
    description:
      "Point the learner at part of a lesson. In the lesson on their screen it " +
      "scrolls the pane to the passage and highlights it, so 'look at this " +
      "part' lands on the right lines. For any other lesson it never moves " +
      "them: your message gets a 'Go to lesson N' card and they choose whether " +
      "to go. Use it when you refer back to something specific (a code block, " +
      "the line that defines a term) or when another lesson covers what they " +
      "are asking. It does not change progress; updateProgress does.",
    input_schema: {
      type: "object",
      properties: {
        lessonId: { type: "integer" },
        quote: {
          type: "string",
          description:
            "3 to 15 words copied exactly from the lesson body, from one " +
            "paragraph, heading, list item or code line. Omit it to point at " +
            "the top of the lesson.",
        },
        reason: {
          type: "string",
          description:
            "For another lesson: one short sentence, in the learner's terms, " +
            "shown on the card. Ignored for the lesson on screen.",
        },
      },
      required: ["lessonId"],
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
  /**
   * The call's `tool_use_id`. `emitWidget` puts it on the widget so that an
   * answer coming back can name which widget asked — two widgets with the same
   * title were otherwise indistinguishable on the wire.
   */
  toolUseId: string,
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
      // Pictures the body shows with :::figure <id>: what the learner sees,
      // in the words of the builder's checked reading of each.
      pictures: (lesson.images ?? []).map((img) => ({
        id: img.id,
        alt: img.alt,
        description: img.description,
        credit: img.credit,
      })),
    });
  },

  async readReference(ctx, input) {
    if (input.what === "curriculum") {
      return JSON.stringify(lessonIndex(ctx.snapshot));
    }
    // Not JSON: it is source to read and adapt, and escaping four widgets into
    // a JSON string makes it harder to read for no gain.
    if (input.what === "widget_recipes") {
      return renderRecipes();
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
    // A learner reading the tutor's lesson follows it to the new one (the
    // shell does the same on this event), so a widget emitted later this turn
    // belongs over the new lesson. One who browsed elsewhere stays put.
    if (ctx.viewingLesson === ctx.currentLesson) ctx.viewingLesson = row.currentLesson;
    ctx.currentLesson = row.currentLesson;
    return JSON.stringify({
      currentLesson: row.currentLesson,
      currentPhase: row.currentPhase,
      completed: row.completedLessons.length,
      runningExample: row.runningExample,
    });
  },

  async showPassage(ctx, input) {
    const lessonId = Number(input.lessonId);
    const found = findLesson(ctx.snapshot, lessonId);
    if (!found) throw new Error(`there is no lesson ${input.lessonId} in this course`);
    const quote = stringOrUndefined(input.quote)?.trim().slice(0, PASSAGE_MAX_CHARS) || null;
    if (quote) {
      const lesson = await readLesson(ctx.snapshot, lessonId);
      if (!containsPassage(`${lesson.title} ${lesson.content}`, quote)) {
        throw new Error(
          `that text is not in lesson ${lessonId}. Quote 3 to 15 words exactly as the lesson ` +
            "has them, from one paragraph, heading, list item or code line (readLesson shows the body).",
        );
      }
    }
    if (lessonId === ctx.viewingLesson) {
      ctx.emit({ type: "point", lessonId, quote });
      return quote
        ? "Scrolled their lesson pane to that passage and highlighted it. They are looking at it now."
        : "Scrolled their lesson pane to the top of the lesson.";
    }
    return (
      `Lesson ${lessonId} is not on their screen (lesson ${ctx.viewingLesson} is), so nothing moved. ` +
      `Your message now carries a "Go to lesson ${lessonId}" card and they decide. The next state ` +
      "message says which lesson they have open; do not assume they went."
    );
  },

  async emitWidget(ctx, input, toolUseId) {
    const source = input.source as Record<string, string> | undefined;
    if (!source || typeof source !== "object") {
      return "source must be an object of filename -> source text";
    }
    if (!source["main.ts"] && !source["main.js"]) {
      return "source must contain exactly one main.ts or main.js whose default export is the template";
    }

    // The lesson on screen, not progress: the pane shows a widget only over the
    // lesson it was stamped with, so stamping any other hides it.
    const lessonId = ctx.viewingLesson;
    // The exercise panel exists only on a lesson with an exercise. Addressed
    // to one that has none, the widget would mount nowhere; the top of the
    // pane is the next best place, and the tool result says which it got.
    const hasExercise =
      input.slot === "exercise" &&
      Boolean((await readLesson(ctx.snapshot, lessonId).catch(() => null))?.exercise);
    const slot = hasExercise ? "exercise" : "reader";
    const context = await buildWidgetContext(ctx.snapshot, lessonId, input.contextKeys);

    ctx.emit({
      type: "widget",
      id: toolUseId,
      title: String(input.title ?? "Widget"),
      source,
      context,
      slot,
      lessonId,
    });
    return (
      // "over lesson N" is read back by `latestWidget()` on reload; keep it.
      `Widget mounted in the ${slot === "exercise" ? "exercise panel" : "lesson pane"}, ` +
      `over lesson ${lessonId}. ` +
      "The learner sees it now. If they answer inside it, that answer arrives as " +
      "their own turn and you should respond to it as you would to a typed reply. " +
      "Ongoing fiddling does not interrupt you; it arrives as context on the answer."
    );
  },

  async runCode(ctx, input, toolUseId) {
    const filename = stringOrUndefined(input.filename) ?? "main.ts";
    // Throws on anything but a plain relative path: it goes into a shell line.
    const command = runCommand(filename);
    const code = String(input.code ?? "");
    const result = await graderSandbox.grade({
      sessionId: ctx.sessionId,
      files: { [filename]: code },
      harnessImage: harnessImage(ctx.snapshot),
      command,
      timeoutMs: 20_000,
    });
    const shown = {
      outcome: result.outcome,
      stdout: truncate(result.stdout),
      stderr: truncate(result.stderr),
      durationMs: result.durationMs,
    };
    // The learner sees the run in the chat; the tutor reads the same fields.
    ctx.emit({ type: "run", id: toolUseId, code, ...shown });
    return JSON.stringify(shown);
  },

  async evaluateExercise(ctx, input) {
    const exerciseId = String(input.exerciseId ?? "");
    const exercise = await readExercise(ctx.snapshot, exerciseId);
    const learnerCode = String(input.learnerCode ?? "");

    const result = await graderSandbox.grade({
      sessionId: ctx.sessionId,
      ...gradeFiles(exercise, learnerCode),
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
  // No `start` event here. The caller yields it directly before awaiting this,
  // because everything emitted through `ctx.emit` is buffered until the whole
  // tool round resolves — which for a start event means arriving after the work
  // it was supposed to announce.
  try {
    if (!handler) throw new Error(`unknown tool: ${block.name}`);
    const output = await handler(
      ctx,
      (block.input ?? {}) as Record<string, unknown>,
      block.id,
    );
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
