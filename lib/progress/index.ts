/**
 * Progress reads and writes.
 *
 * One implementation, two entry points: the tutor's `updateProgress` tool and
 * the Server Actions in `app/actions/progress.ts` both call these. The tool
 * path must NOT go through the Server Action, which has no request context.
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { progress } from "@/lib/db/schema";
import type { Progress } from "@/lib/db/schema";

export async function getOrCreateProgress(
  learnerId: string,
  courseId: string,
): Promise<Progress> {
  const existing = await db.query.progress.findFirst({
    where: and(eq(progress.learnerId, learnerId), eq(progress.courseId, courseId)),
  });
  if (existing) return existing;

  const [row] = await db
    .insert(progress)
    .values({ learnerId, courseId })
    .onConflictDoNothing()
    .returning();

  if (row) return row;

  // Lost the insert race — the other writer's row is authoritative.
  const raced = await db.query.progress.findFirst({
    where: and(eq(progress.learnerId, learnerId), eq(progress.courseId, courseId)),
  });
  if (!raced) throw new Error("progress row vanished after conflict");
  return raced;
}

export interface ProgressPatch {
  currentLesson?: number;
  currentPhase?: number;
  completeLesson?: number;
  skipLesson?: number;
  runningExample?: string;
  note?: string;
}

/**
 * Apply a patch. Array fields are appended in SQL rather than read-modify-
 * written, so two concurrent turns cannot silently drop one another's writes.
 */
export async function applyProgress(
  learnerId: string,
  courseId: string,
  patch: ProgressPatch,
): Promise<Progress> {
  await getOrCreateProgress(learnerId, courseId);

  const set: Record<string, unknown> = { lastSessionAt: new Date() };

  if (patch.currentLesson !== undefined) set.currentLesson = patch.currentLesson;
  if (patch.currentPhase !== undefined) set.currentPhase = patch.currentPhase;
  if (patch.runningExample !== undefined) set.runningExample = patch.runningExample;

  if (patch.completeLesson !== undefined) {
    set.completedLessons = sql`(
      select coalesce(jsonb_agg(distinct value order by value), '[]'::jsonb)
      from jsonb_array_elements(${progress.completedLessons} || ${JSON.stringify([patch.completeLesson])}::jsonb) as value
    )`;
  }
  if (patch.skipLesson !== undefined) {
    set.skippedLessons = sql`(
      select coalesce(jsonb_agg(distinct value order by value), '[]'::jsonb)
      from jsonb_array_elements(${progress.skippedLessons} || ${JSON.stringify([patch.skipLesson])}::jsonb) as value
    )`;
  }
  if (patch.note !== undefined) {
    set.notes = sql`${progress.notes} || ${JSON.stringify([patch.note])}::jsonb`;
  }

  const [row] = await db
    .update(progress)
    .set(set)
    .where(and(eq(progress.learnerId, learnerId), eq(progress.courseId, courseId)))
    .returning();

  if (!row) throw new Error("progress row missing");
  return row;
}

/**
 * Removes one note, the first stored with exactly this text, and returns what
 * is left. By text rather than position: the list is appended to by the tutor
 * as well, so an index from the learner's screen may already be stale. A text
 * that is not there removes nothing (the `coalesce` to 0 matters: a NULL
 * there would make every row's comparison NULL and empty the list).
 */
export async function removeNote(learnerId: string, courseId: string, note: string): Promise<string[]> {
  const [row] = await db
    .update(progress)
    .set({
      notes: sql`(
        select coalesce(jsonb_agg(t.value order by t.ord), '[]'::jsonb)
        from jsonb_array_elements(${progress.notes}) with ordinality as t(value, ord)
        where t.ord <> coalesce((
          select u.ord from jsonb_array_elements(${progress.notes}) with ordinality as u(value, ord)
          where u.value = to_jsonb(${note}::text)
          order by u.ord limit 1
        ), 0)
      )`,
    })
    .where(and(eq(progress.learnerId, learnerId), eq(progress.courseId, courseId)))
    .returning({ notes: progress.notes });
  if (!row) throw new Error("progress row missing");
  return row.notes;
}

export async function noteSessionStart(
  learnerId: string,
  courseId: string,
): Promise<void> {
  await getOrCreateProgress(learnerId, courseId);
  await db
    .update(progress)
    .set({
      totalSessions: sql`${progress.totalSessions} + 1`,
      lastSessionAt: new Date(),
    })
    .where(and(eq(progress.learnerId, learnerId), eq(progress.courseId, courseId)));
}
