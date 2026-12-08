/**
 * Prove a course's exercise tests grade what they claim to.
 *
 *   pnpm check:exercises [courseId] [version]
 *
 * For every exercise that ships `testCode`, through the real GraderSandbox port
 * and the course's pinned image:
 *
 *   solutionCode  must pass, every test   (the tests are satisfiable)
 *   starterCode   must not pass           (the tests test something)
 *
 * A test file that passes the starter grades nothing; one that fails the
 * reference solution fails every learner. Either is a broken exercise, and
 * this is where it shows, rather than in a learner's exercise panel.
 *
 * Defaults to the seed course at its published version. Needs
 * SANDBOX_ENABLED=true and the image built (`pnpm grader:image`).
 */
import { readdir } from "node:fs/promises";
import path from "node:path";
import { publishedVersion } from "../lib/course/owner";
import { loadSnapshot, readExercise } from "../lib/course/snapshot";
import { graderSandbox } from "../lib/sandbox";
import type { GradeResult } from "../lib/sandbox/grader";
import { gradeFiles } from "../lib/sandbox/harness";

const courseId = process.argv[2] ?? "11111111-1111-4111-8111-111111111111";

async function main(): Promise<void> {
  const version = process.argv[3] ?? (await publishedVersion(courseId));
  if (!version) throw new Error(`course ${courseId} has no published version`);
  const snapshot = await loadSnapshot(courseId, version);
  const image = snapshot.runtime.harnessImage ?? process.env.GRADER_IMAGE;
  if (!image) throw new Error("no harness image pinned for this snapshot");

  console.log(`${snapshot.metadata.name} v${version}, image ${image}\n`);

  const ids = (await readdir(path.join(snapshot.dir, "exercises")))
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .sort();

  const sessionId = `check-exercises-${process.pid}`;
  let broken = 0;
  try {
    for (const id of ids) {
      const exercise = await readExercise(snapshot, id);
      if (!exercise.testCode) {
        console.log(`- ${id}: no testCode, not graded`);
        continue;
      }

      const grade = (code: string) =>
        graderSandbox.grade({
          sessionId,
          ...gradeFiles(exercise, code),
          harnessImage: image,
          timeoutMs: Math.min(exercise.timeout || 30_000, 60_000),
        });

      const problems: string[] = [];
      let solved: GradeResult | null = null;
      if (exercise.solutionCode) {
        solved = await grade(exercise.solutionCode);
        if (solved.outcome !== "passed" || solved.tests.length === 0) {
          problems.push(`the reference solution does not pass (${solved.outcome})`);
        }
      } else {
        problems.push("no solutionCode to prove the tests can pass");
      }

      const starter = await grade(exercise.starterCode ?? "");
      if (starter.outcome === "passed") problems.push("the starter code already passes");

      const count = solved?.tests.length ?? 0;
      const failing = starter.tests.filter((t) => !t.passed).length;
      console.log(
        `${problems.length ? "✗" : "✓"} ${id}: ${count} tests; solution ${solved?.outcome ?? "—"} ` +
          `in ${solved?.durationMs ?? "—"} ms; starter ${starter.outcome}, ${failing} failing ` +
          `in ${starter.durationMs} ms`,
      );
      for (const t of solved?.tests ?? []) {
        if (!t.passed) console.log(`    solution fails: ${t.name}\n      ${t.message ?? ""}`);
      }
      for (const p of problems) console.log(`    ${p}`);
      if (problems.length) {
        broken++;
        if (solved && solved.outcome !== "passed") console.log(solved.stdout || solved.stderr);
      }
    }
  } finally {
    await graderSandbox.release(sessionId);
  }

  if (broken) {
    console.log(`\n${broken} broken exercise(s)`);
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
