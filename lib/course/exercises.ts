/**
 * Graded exercises from the builder: written with tests, and proved before
 * they ship.
 *
 * An exercise is graded by its own test file, run in the course's grader image
 * beside the learner's `solution.ts` (lib/sandbox/harness.ts). The builder can
 * write one only when the course pins that image and the packages it bakes,
 * because a test that imports a package the image lacks fails every learner.
 *
 * Proof is the same as `pnpm check:exercises`: the reference solution passes
 * every test, and the starter does not pass. A pair that fails gets
 * one repair with the grader's own output; one that still fails is dropped,
 * since an exercise no learner can pass does more harm than none.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { Exercise, Lesson, RuntimeConfig } from "./types";
import { callTool, mapLimit } from "./tool-call";
import { gradeFiles } from "../sandbox/harness";

const FIX_MODEL = process.env.BUILDER_WRITE_MODEL ?? "claude-opus-5-5";
/** One box per build, reused: grading is a few hundred ms once it is warm. */
const VERIFY_CONCURRENCY = 1;

/** Whether this runtime can grade a builder-written test file. */
export function canGrade(runtime: RuntimeConfig | undefined): runtime is RuntimeConfig & { harnessImage: string } {
  return Boolean(runtime?.harnessImage && runtime.dependencies && Object.keys(runtime.dependencies).length);
}

/** What the exercise author is told about where its tests run. */
export function exerciseEnvironment(runtime: RuntimeConfig & { harnessImage: string }): string {
  const deps = Object.entries(runtime.dependencies ?? {})
    .map(([name, v]) => `${name}@${v}`)
    .join(", ");
  const angular = Boolean(runtime.dependencies?.["@angular/core"]);
  return [
    "Where the exercise runs:",
    `- Node ${runtime.nodeVersion ?? "22"} with these packages and nothing else: ${deps}.`,
    "- The learner's code is the file solution.ts. Node strips its types without checking them, so",
    "  use only erasable TypeScript: no enum, no namespace, no constructor parameter properties,",
    "  no decorators. No DOM, no network, no file system, no timers over a second.",
    "- Your tests are the file solution.test.ts beside it, run with node --test:",
    "    import { test } from \"node:test\";",
    "    import assert from \"node:assert/strict\";",
    "    import { createCart } from \"./solution.ts\";",
    "  Import named exports from \"./solution.ts\" (with the .ts extension), and name every",
    "  export the learner must write in the instructions and the starter.",
    ...(angular
      ? [
          "- Angular's JIT compiler is preloaded. There is no TestBed, no component, no template.",
          "  Get a provided class or store with",
          "    Injector.create({ providers: [TodoStore] }).get(TodoStore)",
          "  and run code that needs an injection context inside runInInjectionContext(injector, fn).",
          "  To seed a store's protected state in a test: patchState(unprotected(store), {...}) with",
          "  unprotected from \"@ngrx/signals/testing\". Signals update synchronously; effects do not",
          "  run in a plain test, so test state and computed values, not effects.",
        ]
      : []),
    "- Write four to eight small tests. Each test name says what it checks in plain words. Every",
    "  assertion carries a message written to the learner: kind, specific, saying what to change",
    "  (\"the old array changed: spread it ([...items, todo]) instead of push()\"). Those messages",
    "  are what the learner sees when a test fails.",
    "- starterCode is the shape the learner fills in: the exports and signatures, with a TODO",
    "  comment where their work goes. It must load without throwing and fail the tests.",
    "- solutionCode is a complete answer that passes every test. Keep it short and idiomatic;",
    "  the tutor may show it after the learner has tried.",
  ].join("\n");
}

const FIX_TOOL: Anthropic.Tool = {
  name: "submitExerciseFix",
  description: "Return the corrected exercise files. Call this exactly once.",
  input_schema: {
    type: "object",
    properties: {
      diagnosis: { type: "string", description: "One sentence: what was wrong." },
      starterCode: { type: "string" },
      solutionCode: { type: "string" },
      testCode: { type: "string" },
    },
    required: ["diagnosis", "starterCode", "solutionCode", "testCode"],
    additionalProperties: false,
  },
};

interface Graded {
  ok: boolean;
  /** What went wrong, from the grader's own output, for the repair and the log. */
  report: string;
  tests: number;
}

type Grade = (exercise: Exercise, code: string) => Promise<import("../sandbox").GradeResult>;

async function prove(exercise: Exercise, grade: Grade): Promise<Graded> {
  const solved = await grade(exercise, exercise.solutionCode ?? "");
  const starter = await grade(exercise, exercise.starterCode ?? "");
  const problems: string[] = [];
  if (solved.outcome !== "passed" || solved.tests.length === 0) {
    const failing = solved.tests.filter((t) => !t.passed).map((t) => `  - ${t.name}: ${t.message ?? ""}`);
    problems.push(
      `The reference solution does not pass (${solved.outcome}).` +
        (failing.length ? `\nFailing tests:\n${failing.join("\n")}` : "") +
        (solved.tests.length === 0 ? `\nOutput:\n${(solved.stderr || solved.stdout).slice(-2_000)}` : ""),
    );
  }
  if (starter.outcome === "passed") problems.push("The starter code already passes every test, so the tests check nothing the learner writes.");
  return { ok: problems.length === 0, report: problems.join("\n\n"), tests: solved.tests.length };
}

/**
 * Prove every exercise that carries tests, repair once, drop what stays
 * broken. Exercises without tests are left alone. Mutates the lessons.
 */
export async function verifyExercises(input: {
  lessons: Lesson[];
  runtime: RuntimeConfig & { harnessImage: string };
  courseName: string;
  log: (line: string) => void;
}): Promise<{ proved: number; repaired: number; dropped: number }> {
  const { graderSandbox, sandboxEnabled } = await import("../sandbox");
  const withTests = input.lessons.filter((l) => l.exercise?.testCode);
  const tally = { proved: 0, repaired: 0, dropped: 0 };
  if (withTests.length === 0) return tally;
  if (!sandboxEnabled) {
    input.log(`exercises: ${withTests.length} written with tests, NOT proved (SANDBOX_ENABLED is not true)`);
    return tally;
  }

  const sessionId = `builder-exercises-${process.pid}-${Date.now()}`;
  const grade: Grade = (exercise, code) =>
    graderSandbox.grade({
      sessionId,
      ...gradeFiles(exercise, code),
      harnessImage: input.runtime.harnessImage,
      timeoutMs: 60_000,
    });

  input.log(`exercises: proving ${withTests.length} in ${input.runtime.harnessImage}`);
  try {
    await mapLimit(withTests, VERIFY_CONCURRENCY, async (lesson) => {
      const exercise = lesson.exercise!;
      let result = await prove(exercise, grade);
      if (result.ok) {
        tally.proved++;
        input.log(`  ✓ lesson ${lesson.id} "${exercise.title}": ${result.tests} tests`);
        return;
      }
      input.log(`  ✗ lesson ${lesson.id} "${exercise.title}": ${result.report.split("\n")[0]} — repairing`);
      try {
        const fix = await callTool({
          model: FIX_MODEL,
          maxTokens: 32_000,
          tool: FIX_TOOL,
          system: [
            `You maintain the graded exercises of "${input.courseName}".`,
            "An exercise's files failed the grader. Fix them so the reference solution passes every",
            "test and the starter does not pass. Keep the exercise's intent, its exports and",
            "its instructions; change the tests only where they are wrong or depend on something the",
            "environment does not have.",
            "",
            exerciseEnvironment(input.runtime),
          ].join("\n"),
          prompt: [
            `Exercise: ${exercise.title}`,
            `Instructions:\n${exercise.instructions}`,
            `\nstarterCode:\n\`\`\`ts\n${exercise.starterCode ?? ""}\n\`\`\``,
            `\nsolutionCode:\n\`\`\`ts\n${exercise.solutionCode ?? ""}\n\`\`\``,
            `\ntestCode:\n\`\`\`ts\n${exercise.testCode ?? ""}\n\`\`\``,
            `\nWhat the grader reported:\n${result.report}`,
          ].join("\n"),
        });
        const next: Exercise = {
          ...exercise,
          starterCode: String(fix.starterCode ?? exercise.starterCode ?? ""),
          solutionCode: String(fix.solutionCode ?? ""),
          testCode: String(fix.testCode ?? ""),
        };
        result = await prove(next, grade);
        if (result.ok) {
          lesson.exercise = next;
          tally.repaired++;
          input.log(`  ✓ lesson ${lesson.id} repaired (${String(fix.diagnosis ?? "").slice(0, 160)}): ${result.tests} tests`);
          return;
        }
      } catch (err) {
        result = { ok: false, report: err instanceof Error ? err.message : String(err), tests: 0 };
      }
      lesson.exercise = undefined;
      tally.dropped++;
      input.log(`  ✗ lesson ${lesson.id}: exercise dropped, still broken after one repair (${result.report.split("\n")[0]})`);
    });
  } finally {
    await graderSandbox.release(sessionId).catch(() => undefined);
  }
  input.log(`exercises: ${tally.proved} proved, ${tally.repaired} repaired, ${tally.dropped} dropped`);
  return tally;
}
