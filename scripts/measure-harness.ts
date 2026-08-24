/**
 * How much of a graded submission is the harness?
 *
 * This is the open question the sandbox addendum ended on, and the one §19 kept
 * open after CubeSandbox was replaced: the sandbox boundary is settled, the
 * latency budget is not. A warm Boxlite exec is single-digit milliseconds. A
 * real test runner over a TypeScript project is plausibly a thousand times
 * that. If so, then every millisecond of sandbox tuning is noise and the thing
 * worth choosing carefully is the runner.
 *
 * Two parts, because they answer different halves:
 *
 *   Part 1 runs through the real `GraderSandbox` port — one warm box per
 *   session, network denied, the exact path a learner's submission takes. Its
 *   numbers are production numbers.
 *
 *   Part 2 boots a LAB box with network enabled so a package manager can run,
 *   because no harness image exists on this machine to pull. Nothing here is
 *   the production path; it exists to price a runner that has to be installed
 *   before it can be timed. In deployment the runner is baked into the pinned
 *   image and the install cost is a build cost, not a per-submission one.
 *
 * Usage:
 *   SANDBOX_ENABLED=true BOXLITE_SECCOMP=false \
 *     pnpm exec tsx --env-file-if-exists=.env scripts/measure-harness.ts
 */
import { graderSandbox, GRADER_LIMITS } from "../lib/sandbox";

const IMAGE = process.env.GRADER_IMAGE ?? "docker.io/library/node:22-alpine";
const SESSION = `measure-${process.pid}`;
const REPEATS = Number(process.env.MEASURE_REPEATS ?? 5);

/** Three passing assertions and one failing one — a plausible exercise suite. */
const TEST_JS = `
const { test } = require('node:test');
const assert = require('node:assert');
const { addTodo, createTodoState } = require('./solution.js');

test('createTodoState starts empty', () => {
  assert.deepStrictEqual(createTodoState().items, []);
});
test('createTodoState defaults the filter', () => {
  assert.strictEqual(createTodoState().filter, 'all');
});
test('addTodo appends', () => {
  const s = createTodoState();
  addTodo(s, 'write the harness');
  assert.strictEqual(s.items.length, 1);
});
test('addTodo does not mutate the original array', () => {
  const s = createTodoState();
  const before = s.items;
  addTodo(s, 'x');
  assert.notStrictEqual(s.items, before);
});
`.trim();

const SOLUTION_JS = `
function createTodoState() {
  return { items: [], filter: 'all' };
}
function addTodo(state, text) {
  state.items = [...state.items, { id: state.items.length + 1, text, done: false }];
  return state;
}
module.exports = { createTodoState, addTodo };
`.trim();

/**
 * The same suite in TypeScript, to price type-stripping on top of the runner.
 *
 * `.mts`, not `.ts`: with no package.json in the workdir Node reads a bare
 * `.ts` file as CommonJS and every `import` in it is a syntax error. The `.mts`
 * extension is unconditionally ESM, which is what a course exercise is written
 * as.
 */
const TEST_TS = `
import { test } from 'node:test';
import assert from 'node:assert';
import { addTodo, createTodoState } from './solution.mts';

test('createTodoState starts empty', () => {
  assert.deepStrictEqual(createTodoState().items, []);
});
test('createTodoState defaults the filter', () => {
  assert.strictEqual(createTodoState().filter, 'all');
});
test('addTodo appends', () => {
  const s = createTodoState();
  addTodo(s, 'write the harness');
  assert.strictEqual(s.items.length, 1);
});
test('addTodo does not mutate the original array', () => {
  const s = createTodoState();
  const before = s.items;
  addTodo(s, 'x');
  assert.notStrictEqual(s.items, before);
});
`.trim();

const SOLUTION_TS = `
interface Todo { id: number; text: string; done: boolean }
interface State { items: Todo[]; filter: string }

export function createTodoState(): State {
  return { items: [], filter: 'all' };
}
export function addTodo(state: State, text: string): State {
  state.items = [...state.items, { id: state.items.length + 1, text, done: false }];
  return state;
}
`.trim();

/**
 * A harness that speaks the protocol `classify()` looks for. Included so the
 * per-test path is measured and PROVEN, not assumed: without the
 * `AGENTTUTOR_RESULT:` line the adapter falls back to exit-code semantics and
 * the learner gets a verdict with no breakdown.
 */
const MARKER_JS = `
const results = [
  { name: 'createTodoState starts empty', passed: true },
  { name: 'addTodo appends', passed: true },
  { name: 'addTodo does not mutate', passed: false, message: 'expected a new array' },
];
console.log('AGENTTUTOR_RESULT:' + JSON.stringify({ tests: results }));
process.exit(results.every((r) => r.passed) ? 0 : 1);
`.trim();

/** The same four assertions again, for the runner a course would reach for. */
const VITEST_TEST = `
import { test, expect } from 'vitest';
import { addTodo, createTodoState } from './solution.js';

test('createTodoState starts empty', () => {
  expect(createTodoState().items).toEqual([]);
});
test('createTodoState defaults the filter', () => {
  expect(createTodoState().filter).toBe('all');
});
test('addTodo appends', () => {
  const s = createTodoState();
  addTodo(s, 'write the harness');
  expect(s.items).toHaveLength(1);
});
test('addTodo does not mutate the original array', () => {
  const s = createTodoState();
  const before = s.items;
  addTodo(s, 'x');
  expect(s.items).not.toBe(before);
});
`.trim();

const VITEST_SOLUTION = `
export function createTodoState() {
  return { items: [], filter: 'all' };
}
export function addTodo(state, text) {
  state.items = [...state.items, { id: state.items.length + 1, text, done: false }];
  return state;
}
`.trim();

interface Sample {
  label: string;
  note: string;
  runs: number[];
  outcome: string;
  tests: number;
  stderr: string;
}

const samples: Sample[] = [];

async function measure(
  label: string,
  note: string,
  files: Record<string, string>,
  command: string,
  repeats = REPEATS,
  timeoutMs = 60_000,
): Promise<Sample> {
  const runs: number[] = [];
  let outcome = "";
  let tests = 0;
  let stderr = "";

  for (let i = 0; i < repeats; i++) {
    const result = await graderSandbox.grade({
      sessionId: SESSION,
      files,
      harnessImage: IMAGE,
      command,
      timeoutMs,
    });
    runs.push(result.durationMs);
    outcome = result.outcome;
    tests = result.tests.length;
    stderr = result.stderr.split("\n").slice(0, 2).join(" ").trim();
  }

  const sample = { label, note, runs, outcome, tests, stderr };
  samples.push(sample);
  console.log(
    `  ${label.padEnd(34)} ${fmt(median(runs)).padStart(9)}  ` +
      `(min ${fmt(Math.min(...runs))}, max ${fmt(Math.max(...runs))})  ` +
      `${outcome}${tests ? `, ${tests} tests` : ""}`,
  );
  return sample;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
}

const fmt = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`);

async function main(): Promise<void> {
  console.log(`image   : ${IMAGE}`);
  console.log(`limits  : ${GRADER_LIMITS.memoryMib} MiB, ${GRADER_LIMITS.cpus} cpu`);
  console.log(`repeats : ${REPEATS}\n`);

  // --- cold ---------------------------------------------------------------
  // The first grade in a session pays for the box. Everything after it does
  // not, which is the entire reason the pool is keyed by session.
  console.log("cold (boot + exec, once per session):");
  const coldStart = Date.now();
  const cold = await graderSandbox.grade({
    sessionId: SESSION,
    files: {},
    harnessImage: IMAGE,
    command: "true",
    timeoutMs: 60_000,
  });
  console.log(
    `  ${"boot + trivial exec".padEnd(34)} ${fmt(Date.now() - coldStart).padStart(9)}  ${cold.outcome}\n`,
  );

  // --- warm ---------------------------------------------------------------
  console.log(`warm (same box, ${REPEATS} runs each, median):`);

  await measure("exec floor: true", "the port's own overhead", {}, "true");

  await measure(
    "node boot: node -e ''",
    "a Node process, doing nothing",
    {},
    "node -e ''",
  );

  await measure(
    "node --test, 4 tests, JS",
    "the runner built into Node 22",
    { "solution.js": SOLUTION_JS, "harness.test.js": TEST_JS },
    "node --test harness.test.js",
  );

  await measure(
    "node --test, 4 tests, TS",
    "same, plus type-stripping",
    { "solution.mts": SOLUTION_TS, "harness.test.mts": TEST_TS },
    "node --experimental-strip-types --test harness.test.mts",
  );

  await measure(
    "protocol: AGENTTUTOR_RESULT",
    "per-test reporting parsed by classify()",
    { "harness.js": MARKER_JS },
    "node harness.js",
  );

  // The tutor's own `runCode` path, at the timeout it actually uses.
  //
  // This is not a comparison, it is a trap being documented. `runCode` shells
  // out to `npx tsx`, and npx is a package-manager resolution before it is an
  // execution: on a network-denied box whose image does not already carry tsx,
  // it does not fail — it hangs, for the whole 20 seconds, and comes back as a
  // timeout that looks like the learner's code was slow. One missing binary in
  // the pinned image, and every demonstration the tutor tries to run stalls.
  await measure(
    "npx tsx (image without tsx)",
    "the runCode path against a stock node image",
    { "solution.mts": `${SOLUTION_TS}\nconsole.log(createTodoState());` },
    "npx --yes tsx solution.mts",
    1,
    20_000,
  );

  console.log();
  await labVitest();

  console.log();
  report();

  await graderSandbox.release(SESSION);
}

/**
 * Part 2 — price a real test runner.
 *
 * Vitest cannot be measured through the port: grader boxes have `network:
 * disabled` by design, and no image on this machine has it baked in. So this
 * builds its own box with egress to the registry, installs once, and then times
 * runs in that same warm box. The install is setup and is reported separately —
 * in deployment it is a `docker build`, not something a learner waits for.
 *
 * Everything else about the box matches `GRADER_LIMITS`, so the run numbers are
 * comparable with Part 1's.
 */
async function labVitest(): Promise<void> {
  console.log("lab (network enabled, NOT the production path):");

  const mod = (await import("@boxlite-ai/boxlite")) as unknown as {
    SimpleBox: new (o: Record<string, unknown>) => {
      exec: (
        cmd: string,
        args?: string[],
        env?: Record<string, string>,
        opts?: { cwd?: string; timeoutSecs?: number },
      ) => Promise<{ exitCode: number; stdout: string; stderr: string }>;
      stop: () => Promise<void>;
    };
  };

  const box = new mod.SimpleBox({
    image: IMAGE,
    memoryMib: GRADER_LIMITS.memoryMib,
    cpus: GRADER_LIMITS.cpus,
    // The registry, and only the registry. A lab box is still a box.
    network: { mode: "enabled", allowNet: ["registry.npmjs.org"] },
    // The default rootfs is too small for a Vitest install — npm fails ENOSPC
    // partway through. Sparse, so this costs nothing until it is used.
    diskSizeGb: 8,
    autoRemove: true,
    security: {
      jailerEnabled: process.env.BOXLITE_JAILER !== "false",
      seccompEnabled: process.env.BOXLITE_SECCOMP !== "false",
    },
  });

  const dir = "/root/lab";
  const write = async (rel: string, body: string) => {
    const b64 = Buffer.from(body, "utf8").toString("base64");
    await box.exec(
      "sh",
      ["-c", 'printf %s "$1" | base64 -d > "$2"', "w", b64, `${dir}/${rel}`],
      undefined,
      { timeoutSecs: 20 },
    );
  };

  try {
    await box.exec("mkdir", ["-p", dir]);
    await write("package.json", JSON.stringify({ name: "lab", type: "module", private: true }));
    await write("solution.js", VITEST_SOLUTION);
    await write("harness.test.js", VITEST_TEST);

    const installStart = Date.now();
    // NOT `--silent`: it suppresses the failure reason along with the progress,
    // and an install that fails without saying why is how this measurement
    // wasted its first run.
    const install = await box.exec(
      "sh",
      ["-lc", "npm i --no-audit --no-fund vitest 2>&1"],
      undefined,
      { cwd: dir, timeoutSecs: 420 },
    );
    const installMs = Date.now() - installStart;

    if (install.exitCode !== 0) {
      console.log(`  vitest install FAILED after ${fmt(installMs)} (exit ${install.exitCode})`);
      for (const line of `${install.stdout}${install.stderr}`.split("\n").slice(-8)) {
        if (line.trim()) console.log(`    ${line}`);
      }
      return;
    }
    console.log(`  ${"npm i vitest (setup, not latency)".padEnd(34)} ${fmt(installMs).padStart(9)}`);

    const runs: number[] = [];
    let outcome = "";
    for (let i = 0; i < REPEATS; i++) {
      const t = Date.now();
      const res = await box.exec("sh", ["-lc", "npx vitest run --reporter=dot"], undefined, {
        cwd: dir,
        timeoutSecs: 120,
      });
      runs.push(Date.now() - t);
      outcome = res.exitCode === 0 ? "passed" : `exit ${res.exitCode}`;
    }
    samples.push({
      label: "vitest run, 4 tests",
      note: "the runner a course would reach for",
      runs,
      outcome,
      tests: 0,
      stderr: "",
    });
    console.log(
      `  ${"vitest run, 4 tests".padEnd(34)} ${fmt(median(runs)).padStart(9)}  ` +
        `(min ${fmt(Math.min(...runs))}, max ${fmt(Math.max(...runs))})  ${outcome}`,
    );
  } catch (err) {
    console.log(`  lab box failed: ${String(err).split("\n")[0]}`);
  } finally {
    await box.stop().catch(() => {});
  }
}

function report(): void {
  const floor = samples.find((s) => s.label.startsWith("exec floor"));
  const nodeTest = samples.find((s) => s.label.startsWith("node --test, 4 tests, JS"));
  if (!floor || !nodeTest) return;

  const floorMs = median(floor.runs);
  const harnessMs = median(nodeTest.runs);

  console.log("--- the answer -------------------------------------------------");
  console.log(`  sandbox exec  : ${fmt(floorMs)}`);
  console.log(`  harness       : ${fmt(harnessMs - floorMs)} on top (node --test)`);
  console.log(
    `  harness share : ${((1 - floorMs / harnessMs) * 100).toFixed(1)}% of a warm submission`,
  );

  const vitest = samples.find((s) => s.label.startsWith("vitest"));
  if (vitest) {
    const vitestMs = median(vitest.runs);
    console.log(
      `  vitest        : ${fmt(vitestMs)} — ${(vitestMs / harnessMs).toFixed(1)}x node --test, ` +
        `${((1 - floorMs / vitestMs) * 100).toFixed(1)}% of the submission`,
    );
  }
  console.log();
  console.log(JSON.stringify({ image: IMAGE, samples }, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error(err);
    await graderSandbox.release(SESSION).catch(() => {});
    process.exit(1);
  });
