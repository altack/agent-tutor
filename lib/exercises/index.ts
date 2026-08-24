/**
 * Exercise submission reads and writes.
 *
 * Same shape as `lib/progress`: one implementation, two entry points. The
 * tutor's `evaluateExercise` tool writes here after the grader returns, and
 * `fetchLesson` reads the latest row back so a reload shows the learner what
 * their last attempt did instead of an empty editor.
 *
 * `durationMs` is not bookkeeping. The sandbox addendum ended on "is the
 * sandbox even the bottleneck?" — a warm-box exec is single-digit milliseconds
 * and a real test harness is plausibly a thousand times that. Every row here is
 * one more measurement of the answer, taken from production traffic rather than
 * from another spike.
 */
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { exerciseSubmissions } from "@/lib/db/schema";

export interface SubmissionRecord {
  learnerId: string;
  courseId: string;
  exerciseId: string;
  code: string;
  passed: boolean;
  testOutput: string;
  durationMs: number;
}

/** The slice a learner is allowed to see of their own last attempt. */
export interface LastSubmission {
  code: string;
  passed: boolean;
  testOutput: string | null;
  durationMs: number | null;
  submittedAt: string;
}

/**
 * Record one graded attempt.
 *
 * Every attempt is kept, not just the latest: the table is the only record of
 * how a learner got to a passing answer, and §17's analytics are about the
 * path, not the destination. Failures are the interesting rows.
 */
export async function recordSubmission(input: SubmissionRecord): Promise<void> {
  await db.insert(exerciseSubmissions).values({
    learnerId: input.learnerId,
    courseId: input.courseId,
    exerciseId: input.exerciseId,
    code: input.code,
    passed: input.passed,
    // Postgres `text` rejects NUL bytes outright. Harness output is whatever a
    // learner's program printed, so it is not guaranteed to be clean UTF-8 text
    // — and a submission that grades fine but 22021s on the way to the table
    // would look like the grader failing.
    testOutput: input.testOutput.replace(/\0/g, ""),
    durationMs: input.durationMs,
  });
}

/** The learner's most recent attempt at one exercise, or null if untried. */
export async function latestSubmission(
  learnerId: string,
  courseId: string,
  exerciseId: string,
): Promise<LastSubmission | null> {
  const row = await db.query.exerciseSubmissions.findFirst({
    where: and(
      eq(exerciseSubmissions.learnerId, learnerId),
      eq(exerciseSubmissions.courseId, courseId),
      eq(exerciseSubmissions.exerciseId, exerciseId),
    ),
    orderBy: desc(exerciseSubmissions.submittedAt),
  });
  if (!row) return null;

  return {
    code: row.code,
    passed: row.passed,
    testOutput: row.testOutput,
    durationMs: row.durationMs,
    submittedAt: row.submittedAt.toISOString(),
  };
}
