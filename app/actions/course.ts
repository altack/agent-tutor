"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { enrollments, sessions } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { findLesson, loadSnapshot, readLesson } from "@/lib/course/snapshot";
import { stripRedundantTitle } from "@/lib/course/lesson-body";
import { latestSubmission, type LastSubmission } from "@/lib/exercises";

const Args = z.object({
  courseId: z.uuid(),
  lessonId: z.int().min(1).max(10_000),
});

export interface ExerciseView {
  id: string;
  title: string;
  instructions: string;
  /** What the editor opens on. Empty when the course ships no scaffold. */
  starterCode: string;
  /** Revealed one at a time by the learner, never all at once. */
  hints: string[];
  /** Their own most recent attempt, so a reload is not a blank page. */
  lastSubmission: LastSubmission | null;
}

export interface LessonView {
  id: number;
  title: string;
  phaseTitle: string;
  estimatedMinutes: number;
  objectives: string[];
  content: string;
  exercise: ExerciseView | null;
  prevId: number | null;
  nextId: number | null;
}

/**
 * Read a lesson for the learner's own reading pane.
 *
 * Pinned to the version their active session started on, not to the course's
 * current pointer — otherwise a publish mid-session would have them reading v2
 * while the tutor teaches v1.
 *
 * Note what is NOT returned: `solutionCode`, and `testCode` with it. Both are
 * stripped here exactly as `solutionCode` is in the tutor's `readLesson` tool,
 * because a learner with devtools is as capable of reading a network response
 * as anyone — and an exercise whose tests are visible is an exercise you pass
 * by writing to the tests.
 */
export async function fetchLesson(input: unknown): Promise<LessonView> {
  const learner = await requireUser();
  const { courseId, lessonId } = Args.parse(input);

  const enrolled = await db.query.enrollments.findFirst({
    where: and(
      eq(enrollments.learnerId, learner.id),
      eq(enrollments.courseId, courseId),
      eq(enrollments.status, "active"),
    ),
  });
  if (!enrolled) throw new Error("not enrolled");

  const active = await db.query.sessions.findFirst({
    where: and(
      eq(sessions.learnerId, learner.id),
      eq(sessions.courseId, courseId),
      eq(sessions.status, "active"),
    ),
  });

  const snapshot = await loadSnapshot(courseId, active?.snapshotVersion);
  const lesson = await readLesson(snapshot, lessonId);
  const found = findLesson(snapshot, lessonId);

  const flat = snapshot.phases.flatMap((p) => p.lessons.map((l) => l.id));
  const i = flat.indexOf(lessonId);

  const exercise = lesson.exercise;

  return {
    id: lesson.id,
    title: lesson.title,
    phaseTitle: found?.phase.title ?? "",
    estimatedMinutes: lesson.estimatedMinutes,
    objectives: lesson.objectives,
    // The pane draws the title itself; a body that opens by repeating it draws
    // it twice. Stripped here rather than in the pane so the tutor's own
    // `readLesson` still sees the snapshot byte for byte.
    content: stripRedundantTitle(lesson.content, lesson.title),
    exercise: exercise
      ? {
          id: exercise.id,
          title: exercise.title,
          instructions: exercise.instructions,
          starterCode: exercise.starterCode ?? "",
          hints: exercise.hints,
          lastSubmission: await latestSubmission(learner.id, courseId, exercise.id),
        }
      : null,
    prevId: i > 0 ? (flat[i - 1] ?? null) : null,
    nextId: i >= 0 && i < flat.length - 1 ? (flat[i + 1] ?? null) : null,
  };
}
