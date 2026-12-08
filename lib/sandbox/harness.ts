/**
 * The contract between the app and an AgentTutor grader image.
 *
 * An image built from grader/ by `pnpm grader:image` keeps its harness under
 * /opt/agenttutor: `grade` runs a node:test file through the reporter that
 * prints AGENTTUTOR_RESULT, and `run` executes one file with the same
 * preloads. Everything that knows those paths is here.
 */
import type { Exercise } from "@/lib/course/types";

export const HARNESS_DIR = "/opt/agenttutor";

/** A plain relative path: interpolated into a shell command, so held tight. */
const SAFE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}(\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}){0,3}$/;

export function isSafeFilename(name: string): boolean {
  return SAFE_FILENAME.test(name) && !name.includes("..");
}

/**
 * What a graded run writes and executes.
 *
 * With `testCode`, the course's test file goes in beside the learner's
 * `solution.ts` and runs through the image's node:test harness. Both come from
 * the immutable snapshot or the learner, never from the model, so the tutor
 * still cannot substitute tests of its own. The test file is written second
 * and under a fixed name, so nothing in the submission can replace it.
 *
 * Without it, the image is trusted to bake its own tests behind
 * `npm run test:harness`, the convention that predates `testCode`.
 */
export function gradeFiles(
  exercise: Pick<Exercise, "testCode">,
  learnerCode: string,
): { files: Record<string, string>; command?: string } {
  if (!exercise.testCode) return { files: { "solution.ts": learnerCode } };
  return {
    files: { "solution.ts": learnerCode, "solution.test.ts": exercise.testCode },
    command:
      `if [ ! -x ${HARNESS_DIR}/grade ]; then ` +
      `echo "This exercise ships tests, but the course's grader image has no ` +
      `${HARNESS_DIR}/grade. Build one with pnpm grader:image." >&2; exit 2; fi; ` +
      `exec ${HARNESS_DIR}/grade solution.test.ts`,
  };
}

/**
 * The command runCode uses for one file.
 *
 * Not `npx tsx`: on a network-denied box without tsx baked in, npx sits on the
 * registry for the whole timeout and returns looking like slow code. Node
 * strips types itself. An AgentTutor image's `run` adds the course's preloads,
 * so a demonstration loads exactly as grading would; any other image gets
 * plain `node`.
 */
export function runCommand(filename: string): string {
  if (!isSafeFilename(filename)) {
    throw new Error(`filename must be a plain relative path like main.ts, got ${filename}`);
  }
  return (
    `if [ -x ${HARNESS_DIR}/run ]; then exec ${HARNESS_DIR}/run ${filename}; ` +
    `else exec node ${filename}; fi`
  );
}
