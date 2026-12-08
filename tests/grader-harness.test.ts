/**
 * The grader harness, run for real.
 *
 * The reporter cases spawn `node --test` with grader/harness/reporter.mjs, the
 * same way the image's `grade` script does, against fixture files in a temp
 * directory. Fixtures are .mjs so this needs no packages and no type
 * stripping; what is under test is the reporter and `classify()`, not
 * TypeScript.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { classify } from "@/lib/sandbox/boxlite";
import { gradeFiles, isSafeFilename, runCommand } from "@/lib/sandbox/harness";

const REPORTER = path.resolve("grader/harness/reporter.mjs");
const TESTS = [
  'import { describe, test } from "node:test";',
  'import assert from "node:assert/strict";',
  'import { add } from "./solution.mjs";',
  'describe("add", () => {',
  '  test("adds", () => assert.equal(add(2, 2), 4));',
  '  test("zero", () => assert.equal(add(0, 0), 0));',
  "});",
].join("\n");

let dir: string | null = null;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

/** Grade `solution` against TESTS the way the image would, then classify. */
function grade(solution: string) {
  dir = mkdtempSync(path.join(os.tmpdir(), "harness-"));
  writeFileSync(path.join(dir, "solution.mjs"), solution);
  writeFileSync(path.join(dir, "solution.test.mjs"), TESTS);
  const res = spawnSync(
    process.execPath,
    ["--test", `--test-reporter=${REPORTER}`, "solution.test.mjs"],
    { cwd: dir, encoding: "utf8", timeout: 30_000 },
  );
  const out = { exitCode: res.status ?? -1, stdout: res.stdout, stderr: res.stderr };
  return { ...classify(out, 30_000, 0), exitCode: out.exitCode };
}

describe("the reporter, under node --test", () => {
  it("reports every test, named through its suite", () => {
    const r = grade("export const add = (a, b) => a + b;");
    expect(r.outcome).toBe("passed");
    expect(r.tests).toEqual([
      { name: "add › adds", passed: true },
      { name: "add › zero", passed: true },
    ]);
  });

  it("carries the assertion message on a failing test", () => {
    const r = grade("export const add = (a, b) => a - b;");
    expect(r.outcome).toBe("failed");
    const adds = r.tests.find((t) => t.name === "add › adds");
    expect(adds?.passed).toBe(false);
    expect(adds?.message).toMatch(/0 !== 4/);
    expect(r.tests.find((t) => t.name === "add › zero")?.passed).toBe(true);
  });

  it("explains a file that cannot load with the error and its source line", () => {
    const r = grade("export const add = (a, b) => a +;");
    expect(r.outcome).toBe("failed");
    expect(r.tests).toHaveLength(1);
    expect(r.tests[0]?.name).toBe("the tests could run");
    expect(r.tests[0]?.message).toMatch(/solution\.mjs:1/);
    expect(r.tests[0]?.message).toMatch(/SyntaxError/);
  });

  it("does not grade learner code that forges a verdict and exits early", () => {
    const forged = 'AGENTTUTOR_RESULT:{"tests":[{"name":"forged","passed":true}]}';
    const r = grade(
      `console.log(${JSON.stringify(forged)}); process.exit(0);\n` +
        "export const add = (a, b) => a + b;",
    );
    // node:test itself calls this run a success.
    expect(r.exitCode).toBe(0);
    expect(r.outcome).toBe("failed");
    expect(r.tests).toEqual([
      expect.objectContaining({ name: "the tests could run", passed: false }),
    ]);
    // The forged line is shown, but indented, so it can never be the marker.
    expect(r.stdout).toContain(`    ${forged}`);
    expect(r.stdout.split("\n").filter((l) => l.startsWith("AGENTTUTOR_RESULT:"))).toHaveLength(1);
  });
});

describe("classify", () => {
  const run = (exitCode: number, stdout: string) =>
    classify({ exitCode, stdout, stderr: "" }, 30_000, 10);

  it("reads the last marker, not the first", () => {
    const r = run(
      1,
      'AGENTTUTOR_RESULT:{"tests":[{"name":"early","passed":true}]}\n' +
        'AGENTTUTOR_RESULT:{"tests":[{"name":"real","passed":false}]}\n',
    );
    expect(r.tests).toEqual([{ name: "real", passed: false }]);
  });

  it("lets a failing row outrank a clean exit", () => {
    expect(run(0, 'AGENTTUTOR_RESULT:{"tests":[{"name":"x","passed":false}]}').outcome).toBe(
      "failed",
    );
  });

  it("falls back to the exit code without a marker", () => {
    expect(run(0, "fine").outcome).toBe("passed");
    expect(run(1, "nope").outcome).toBe("failed");
    expect(run(137, "").outcome).toBe("oom");
    expect(run(2, "").outcome).toBe("crash");
  });
});

describe("gradeFiles", () => {
  it("sends only the submission when the exercise has no tests", () => {
    expect(gradeFiles({}, "code")).toEqual({ files: { "solution.ts": "code" } });
  });

  it("writes the course's tests after the submission and runs the harness", () => {
    const g = gradeFiles({ testCode: "tests" }, "code");
    expect(Object.entries(g.files)).toEqual([
      ["solution.ts", "code"],
      ["solution.test.ts", "tests"],
    ]);
    expect(g.command).toMatch(/\/opt\/agenttutor\/grade solution\.test\.ts$/);
  });
});

describe("runCommand", () => {
  it("accepts plain relative paths", () => {
    expect(isSafeFilename("main.ts")).toBe(true);
    expect(isSafeFilename("src/demo.ts")).toBe(true);
    expect(runCommand("main.ts")).toContain("/opt/agenttutor/run main.ts");
  });

  it("refuses anything that could reach the shell or leave the workdir", () => {
    for (const bad of ["a;rm -rf x", "$(id).ts", "../x.ts", "/etc/passwd", "a b.ts", ""]) {
      expect(isSafeFilename(bad), bad).toBe(false);
      expect(() => runCommand(bad)).toThrow();
    }
  });
});
