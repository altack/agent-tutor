import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses, progress, sessions } from "@/lib/db/schema";
import { loadSnapshot } from "@/lib/course/snapshot";
import type { ResumeCard } from "./index";

/**
 * What the learner home shows beyond the course cards: the next lesson in each
 * course and honest totals. Time is the sum of the lesson lengths the course
 * gives for lessons actually completed, not time on the page, and it says so.
 */

export interface NextLesson {
  courseId: string;
  lessonId: number;
  title: string;
  phaseTitle: string;
  minutes: number;
  state: "in-progress" | "up-next" | "finished";
}

export interface CourseOutline {
  courseId: string;
  phases: { title: string; lessons: number; done: number }[];
  minutes: number;
}

export interface HomeTotals {
  lessonsDone: number;
  lessonsTotal: number;
  minutesLearned: number;
  coursesFinished: number;
  coursesActive: number;
}

export async function homeDetails(userId: string, resume: ResumeCard[]) {
  const ids = resume.map((c) => c.id);
  if (!ids.length) {
    return { next: [] as NextLesson[], outlines: [] as CourseOutline[], totals: emptyTotals() };
  }

  const [rows, active, versions] = await Promise.all([
    db
      .select({ courseId: progress.courseId, completed: progress.completedLessons })
      .from(progress)
      .where(and(eq(progress.learnerId, userId), inArray(progress.courseId, ids))),
    db
      .select({ courseId: sessions.courseId, version: sessions.snapshotVersion })
      .from(sessions)
      .where(and(eq(sessions.learnerId, userId), eq(sessions.status, "active"), inArray(sessions.courseId, ids))),
    db
      .select({ id: courses.id, version: courses.currentVersion })
      .from(courses)
      .where(inArray(courses.id, ids)),
  ]);

  const completedBy = new Map(rows.map((r) => [r.courseId, new Set(r.completed ?? [])]));
  // The version the learner is actually reading: their session's, else the published one.
  const versionOf = new Map(versions.map((v) => [v.id, v.version]));
  for (const a of active) versionOf.set(a.courseId, a.version);

  const next: NextLesson[] = [];
  const outlines: CourseOutline[] = [];
  const totals = emptyTotals();

  await Promise.all(
    resume.map(async (card) => {
      const done = completedBy.get(card.id) ?? new Set<number>();
      totals.lessonsDone += done.size;
      totals.lessonsTotal += card.totalLessons;
      const finished = card.totalLessons > 0 && done.size >= card.totalLessons;
      if (finished) totals.coursesFinished += 1;
      else totals.coursesActive += 1;

      const version = versionOf.get(card.id);
      if (!version) return;
      try {
        const snap = await loadSnapshot(card.id, version);
        const lessons = snap.phases.flatMap((p) => p.lessons.map((l) => ({ ...l, phaseTitle: p.title })));
        totals.minutesLearned += lessons
          .filter((l) => done.has(l.id))
          .reduce((n, l) => n + (l.estimatedMinutes || 0), 0);
        outlines.push({
          courseId: card.id,
          minutes: lessons.reduce((n, l) => n + (l.estimatedMinutes || 0), 0),
          phases: snap.phases.map((p) => ({
            title: p.title,
            lessons: p.lessons.length,
            done: p.lessons.filter((l) => done.has(l.id)).length,
          })),
        });
        const current =
          lessons.find((l) => l.id === card.currentLesson && !done.has(l.id)) ??
          lessons.find((l) => !done.has(l.id)) ??
          lessons.at(-1);
        if (current) {
          next.push({
            courseId: card.id,
            lessonId: current.id,
            title: current.title,
            phaseTitle: current.phaseTitle,
            minutes: current.estimatedMinutes || 0,
            state: finished ? "finished" : done.size > 0 ? "in-progress" : "up-next",
          });
        }
      } catch {
        /* a course whose snapshot cannot be read still shows its card */
      }
    }),
  );

  // Keep the order of the cards: most recently touched first.
  const order = new Map(ids.map((id, i) => [id, i]));
  next.sort((a, b) => order.get(a.courseId)! - order.get(b.courseId)!);
  return { next, outlines, totals };
}

function emptyTotals(): HomeTotals {
  return { lessonsDone: 0, lessonsTotal: 0, minutesLearned: 0, coursesFinished: 0, coursesActive: 0 };
}
