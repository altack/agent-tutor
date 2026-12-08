/**
 * AgentTutor's `node:test` reporter — what turns a test run into the
 * `AGENTTUTOR_RESULT:` line `classify()` in lib/sandbox/boxlite.ts parses.
 *
 * It runs in the PARENT process of `node --test`. Test files, and the learner
 * code they import, run in child processes, and a child's stdout is a pipe to
 * this process, not the box's stdout. So nothing the learner prints reaches the
 * grader except through the `test:stdout` events handled below, which are
 * indented on the way out: no line of learner output can begin with the result
 * marker, and printing a fake verdict does not grade.
 *
 * Output is meant to be read twice: by `classify()`, which wants the marker
 * line, and by the tutor and the learner, who get the plain lines above it in
 * `stdout` and want to know what failed and why.
 */

const MARKER = "AGENTTUTOR_RESULT:";
/** Enough of an assertion message to act on; the full one is in the stack. */
const MAX_MESSAGE = 1_200;

/** @param {AsyncIterable<{type: string, data: any}>} source */
export default async function* agentTutorReporter(source) {
  /** @type {{name: string, passed: boolean, message?: string}[]} */
  const tests = [];
  /** Names of the tests currently open, by nesting depth, for "suite › test". */
  const open = [];
  /** Files that reported at least one test of their own. */
  const filesWithTests = new Set();
  /** What each file's process wrote to stderr, for explaining a crash. */
  const stderrByFile = new Map();

  for await (const event of source) {
    const { type, data } = event;

    if (type === "test:stdout" || type === "test:stderr") {
      const message = String(data.message ?? "");
      if (type === "test:stderr") {
        const key = String(data.file ?? "");
        stderrByFile.set(key, (stderrByFile.get(key) ?? "") + message);
      }
      // Node's own frames are noise to a learner and tokens to the tutor.
      if (/node:internal|^Node\.js v\d/.test(message)) continue;
      yield indent(message);
      continue;
    }

    if (type === "test:start") {
      open.length = data.nesting;
      open[data.nesting] = data.name;
      continue;
    }

    if (type !== "test:pass" && type !== "test:fail") continue;

    const passed = type === "test:pass";
    const kind = data.details?.type;
    // The file itself, as opposed to a test inside it: named by the path it
    // was given on the command line, while `file` is absolute.
    const isFileLevel =
      data.nesting === 0 &&
      typeof data.file === "string" &&
      (data.file === data.name ||
        data.file.endsWith(`/${data.name}`) ||
        data.file.endsWith(`\\${data.name}`));

    // A suite's verdict is the roll-up of its children, which were already
    // recorded. Counting it again would double every failure.
    if (kind === "suite") continue;

    if (isFileLevel) {
      // Reported when the file could not run its tests: a syntax error in the
      // learner's code, an import that does not resolve, or a process that
      // exited early. A file that "passed" without a single test of its own is
      // the last case — learner code calling process.exit(0) at import — and
      // is not a pass.
      if (passed && filesWithTests.has(data.file)) continue;
      const name = "the tests could run";
      const message = passed
        ? "The process exited before any test ran. Does the code call process.exit()?"
        : crashSummary(stderrByFile.get(data.name) ?? "") ||
          messageOf(data.details?.error) ||
          "The test file failed to run.";
      tests.push({ name, passed: false, message });
      yield `not ok - ${name}\n${indent(message)}`;
      continue;
    }

    if (data.file) filesWithTests.add(data.file);
    const name = [...open.slice(0, data.nesting), data.name].join(" › ");
    const message = passed ? undefined : messageOf(data.details?.error);
    tests.push(message ? { name, passed, message } : { name, passed });
    yield `${passed ? "ok" : "not ok"} - ${name}\n${message ? indent(message) : ""}`;
  }

  // Always last, always present — an empty list still says "the harness ran".
  yield `${MARKER}${JSON.stringify({ tests })}\n`;
}

/**
 * The useful part of a failure. node:test wraps the real error: `cause` holds
 * the AssertionError (or whatever the learner's code threw) and the wrapper's
 * own message is "test failed".
 */
function messageOf(error) {
  if (!error) return "";
  const inner = error.cause ?? error;
  let text =
    typeof inner === "object" && inner !== null
      ? String(inner.message ?? inner).trimEnd()
      : String(inner).trimEnd();
  if (inner?.code === "ERR_ASSERTION" && "expected" in inner && !text.includes("\n")) {
    text += `\n  expected: ${safe(inner.expected)}\n  actual:   ${safe(inner.actual)}`;
  }
  return text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE)}…` : text;
}

/**
 * The part of a crashed process's stderr that says what went wrong: the
 * source frame Node prints above an uncaught error, and the error line itself.
 *
 *   solution.ts:1
 *   export const add = (a: number, b: number) => a +;
 *                                                   ^
 *   SyntaxError [ERR_INVALID_TYPESCRIPT_SYNTAX]: Expression expected
 */
function crashSummary(stderr) {
  const lines = stderr.split("\n");
  const at = lines.findIndex((l) => /^[A-Za-z]*Error\b/.test(l));
  if (at < 0) return "";
  let start = at;
  for (let i = at - 1; i >= Math.max(0, at - 6); i--) {
    if (lines[i].startsWith("file://")) {
      start = i;
      break;
    }
  }
  const text = lines
    .slice(start, at + 1)
    .filter((l) => l.trim() !== "")
    // The box's absolute path says nothing the file name does not.
    .map((l) => l.replace(/^file:\/\/\S*\//, ""))
    .join("\n");
  return text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE)}…` : text;
}

function safe(value) {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function indent(text) {
  if (!text) return "";
  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  return `${body
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n")}\n`;
}
