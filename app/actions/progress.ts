"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { applyProgress, getOrCreateProgress, removeNote } from "@/lib/progress";
import { track } from "@/lib/analytics";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { sessions } from "@/lib/db/schema";
import { markCheckShared, saveCheck } from "@/lib/course/checks";

/**
 * Server Actions are public endpoints with attacker-controlled arguments.
 * Three rules, applied without exception (§13.3):
 *
 *  1. Re-derive the user server-side. Never accept a `learnerId` argument.
 *  2. Make ownership a query predicate, not a fetch followed by an `if`.
 *  3. Validate every argument with Zod before anything touches the database.
 *
 * These wrap the same `lib/progress` functions the tutor's `updateProgress`
 * tool calls — one implementation, two entry points. The tool path must not go
 * through the action itself, which has no request context.
 */

const MarkComplete = z.object({
  courseId: z.uuid(),
  lessonId: z.int().min(1).max(10_000),
});

export async function markLessonComplete(input: unknown): Promise<void> {
  const learner = await requireUser();
  const { courseId, lessonId } = MarkComplete.parse(input);

  await applyProgress(learner.id, courseId, {
    completeLesson: lessonId,
    currentLesson: lessonId + 1,
  });

  await track({
    courseId,
    learnerId: learner.id,
    eventType: "lesson_completed",
    payload: { lessonId },
  });

  revalidatePath(`/learn/${courseId}`);
}

const SetExample = z.object({
  courseId: z.uuid(),
  runningExample: z.string().min(1).max(255),
});

export async function setRunningExample(input: unknown): Promise<void> {
  const learner = await requireUser();
  const { courseId, runningExample } = SetExample.parse(input);
  await applyProgress(learner.id, courseId, { runningExample });
  revalidatePath(`/learn/${courseId}`);
}

export async function readProgress(courseId: string) {
  const learner = await requireUser();
  return getOrCreateProgress(learner.id, z.uuid().parse(courseId));
}

const Note = z.object({
  courseId: z.uuid(),
  lessonId: z.int().min(1).max(10_000),
  text: z.string().min(1).max(2_000),
});

/**
 * Learner notes.
 *
 * `progress.notes` and the `note` patch have existed since the schema landed;
 * nothing reached them. The lesson number is prefixed into the stored string
 * rather than modelled separately, because a note without its context is
 * useless and a second table for one string is not worth the migration.
 */
export async function addNote(input: unknown): Promise<string[]> {
  const learner = await requireUser();
  const { courseId, lessonId, text } = Note.parse(input);

  const row = await applyProgress(learner.id, courseId, {
    note: `L${lessonId}: ${text.trim()}`,
  });

  revalidatePath(`/learn/${courseId}`);
  return row.notes;
}

const DeleteNote = z.object({
  courseId: z.uuid(),
  note: z.string().min(1).max(4_000),
});

/** Deletes one of the learner's notes, matched by its stored text. */
export async function deleteNote(input: unknown): Promise<string[]> {
  const learner = await requireUser();
  const { courseId, note } = DeleteNote.parse(input);
  const notes = await removeNote(learner.id, courseId, note);
  revalidatePath(`/learn/${courseId}`);
  return notes;
}

const SeenUpdate = z.object({ sessionId: z.uuid() });

/** The learner has read what changed in the course's new version. */
export async function markUpdateSeen(input: unknown): Promise<void> {
  const learner = await requireUser();
  const { sessionId } = SeenUpdate.parse(input);
  await db
    .update(sessions)
    .set({ updateSeenAt: new Date() })
    .where(and(eq(sessions.id, sessionId), eq(sessions.learnerId, learner.id)));
}

const CheckKey = z.object({
  courseId: z.uuid(),
  lessonId: z.int().min(1).max(10_000),
  checkId: z.string().min(1).max(255),
});
const FinishedCheck = CheckKey.extend({
  answers: z.array(z.unknown()).max(200),
  result: z.unknown(),
});

/**
 * A lesson check the learner finished: a course widget's answers and result,
 * or the checkpoint's picks. Filed under the version the learner is studying,
 * which is their active session's.
 */
export async function saveLessonCheck(input: unknown): Promise<void> {
  const learner = await requireUser();
  const { courseId, lessonId, checkId, answers, result } = FinishedCheck.parse(input);
  // The widget writes the answers, so they are bounded here, not trusted.
  if (JSON.stringify([answers, result ?? null]).length > 64_000) throw new Error("check too large");
  const session = await db.query.sessions.findFirst({
    where: and(eq(sessions.learnerId, learner.id), eq(sessions.courseId, courseId), eq(sessions.status, "active")),
  });
  if (!session) return;
  await saveCheck({
    learnerId: learner.id,
    courseId,
    version: session.snapshotVersion,
    lessonId,
    checkId,
    answers,
    result,
  });
}

export async function markLessonCheckShared(input: unknown): Promise<void> {
  const learner = await requireUser();
  await markCheckShared({ learnerId: learner.id, ...CheckKey.parse(input) });
}
