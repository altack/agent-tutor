/**
 * A learner's finished lesson checks: the course's own widgets and the phase
 * checkpoint. The widget runs in a sandbox and starts fresh on every load, so
 * what was finished is kept here and the lesson shows it as finished.
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { lessonChecks } from "@/lib/db/schema";
import type { SavedCheck } from "./check-result";

export interface CheckKey {
  learnerId: string;
  courseId: string;
  lessonId: number;
  checkId: string;
}

/** One lesson's finished checks, by check id. */
export async function savedChecks(
  learnerId: string,
  courseId: string,
  version: string,
  lessonId: number,
): Promise<Record<string, SavedCheck>> {
  const rows = await db.query.lessonChecks.findMany({
    where: and(
      eq(lessonChecks.learnerId, learnerId),
      eq(lessonChecks.courseId, courseId),
      eq(lessonChecks.version, version),
      eq(lessonChecks.lessonId, lessonId),
    ),
  });
  return Object.fromEntries(
    rows.map((r) => [r.checkId, { answers: r.answers, result: r.result ?? null, shared: r.sharedAt !== null }]),
  );
}

/** A finished check. A later finish of the same check replaces it. */
export async function saveCheck(
  key: CheckKey & { version: string; answers: unknown[]; result: unknown },
): Promise<void> {
  const values = { ...key, result: key.result ?? null, sharedAt: null, completedAt: new Date() };
  await db
    .insert(lessonChecks)
    .values(values)
    .onConflictDoUpdate({
      target: [lessonChecks.learnerId, lessonChecks.courseId, lessonChecks.lessonId, lessonChecks.checkId],
      set: { version: key.version, answers: key.answers, result: values.result, sharedAt: null, completedAt: values.completedAt },
    });
}

/** The learner talked a finished check over with the tutor. */
export async function markCheckShared(key: CheckKey): Promise<void> {
  await db
    .update(lessonChecks)
    .set({ sharedAt: sql`now()` })
    .where(
      and(
        eq(lessonChecks.learnerId, key.learnerId),
        eq(lessonChecks.courseId, key.courseId),
        eq(lessonChecks.lessonId, key.lessonId),
        eq(lessonChecks.checkId, key.checkId),
      ),
    );
}
