"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { enrollments, sessions } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { findLesson, loadSnapshot, narrationHash, readLesson } from "@/lib/course/snapshot";
import { checkpointQuestions, type CheckpointView } from "@/lib/course/checkpoint";
import { publishedVersion } from "@/lib/course/owner";
import { stripRedundantTitle } from "@/lib/course/lesson-body";
import { buildWidgetContext } from "@/lib/course/widget-context";
import { latestSubmission, type LastSubmission } from "@/lib/exercises";
import { savedChecks } from "@/lib/course/checks";
import type { SavedCheck } from "@/lib/course/check-result";
import type { Lesson } from "@/lib/course/types";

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

/**
 * A widget the course ships, as opposed to one the tutor writes mid-session.
 *
 * Same shape `ArrowIsland` mounts either way — the difference is provenance and
 * lifetime. A published widget is part of the lesson, identical for every
 * learner, and it is there before the tutor says anything.
 */
export interface PublishedWidget {
  id: string;
  title: string;
  source: Record<string, string>;
  context: Record<string, unknown>;
}

/**
 * The lesson's recorded voice-over. Each segment names the block of the body
 * it talks about (numbered by `lessonBlocks`), so the reader can mark it.
 */
export interface NarrationView {
  /** The MP3, served by app/api/narration. */
  src: string;
  durationS: number;
  segments: { block: number; start: number; end: number }[];
}

export interface FigureView {
  id: string;
  title: string;
  caption: string;
  /** The page, served by app/api/figure. Add `?theme=light` for the light one. */
  src: string;
}

/** A picture from the sources, placed in the body by `:::figure <id>`. */
export interface ImageView {
  id: string;
  /** Served by app/api/media. */
  src: string;
  width: number;
  height: number;
  alt: string;
  description: string;
  credit: string;
}

export interface LessonView {
  id: number;
  title: string;
  phaseTitle: string;
  estimatedMinutes: number;
  objectives: string[];
  content: string;
  exercise: ExerciseView | null;
  widgets: PublishedWidget[];
  /** Built in advance with the Anatomy skill; framed, never inlined. */
  figures: FigureView[];
  images: ImageView[];
  narration: NarrationView | null;
  /** On the last lesson of a phase that has one: the phase's checkpoint. */
  checkpoint: CheckpointView | null;
  /** The learner's finished checks in this lesson, by check id. */
  checks: Record<string, SavedCheck>;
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
/**
 * The lesson's audio: from the pinned version, or else from the current one
 * when it was recorded later for this same text. Audio comes as a patch
 * version, and a learner mid-course keeps the version they started on, so
 * without the second look nobody in a session would hear audio made today.
 */
async function narrationFor(courseId: string, version: string, lesson: Lesson): Promise<NarrationView | null> {
  const view = (from: string, n: NonNullable<Lesson["narration"]>): NarrationView => ({
    src: `/api/narration/${courseId}/${from}/${lesson.id}`,
    durationS: n.durationS,
    segments: n.segments.map(({ block, start, end }) => ({ block, start, end })),
  });
  // `writeSnapshot` keeps only a narration that matches the body.
  if (lesson.narration) return view(version, lesson.narration);

  const current = await publishedVersion(courseId);
  if (!current || current === version) return null;
  const later = await loadSnapshot(courseId, current)
    .then((s) => readLesson(s, lesson.id))
    .catch(() => null);
  // Same body, byte for byte: the hash is of the text this learner reads.
  if (later?.narration && later.narration.contentHash === narrationHash(lesson.content)) {
    return view(current, later.narration);
  }
  return null;
}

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

  // No active session means nothing is pinned yet, so fall back to the version
  // the DATABASE says is current — never to whatever `loadSnapshot` would find
  // newest on disk, which outlives the rows that pointed at it.
  const version = active?.snapshotVersion ?? (await publishedVersion(courseId));
  if (!version) throw new Error("course has no published version");

  const snapshot = await loadSnapshot(courseId, version);
  const lesson = await readLesson(snapshot, lessonId);
  const found = findLesson(snapshot, lessonId);

  const flat = snapshot.phases.flatMap((p) => p.lessons.map((l) => l.id));
  const i = flat.indexOf(lessonId);

  const exercise = lesson.exercise;

  // Read from the lesson body, which inlines them, rather than through
  // `readWidget` — that is a second file read for source we already hold. The
  // context slice is built by the same function the tutor's live widgets use,
  // so a widget cannot see one set of values when the course ships it and
  // another when the tutor emits it.
  const widgets: PublishedWidget[] = await Promise.all(
    (lesson.widgets ?? [])
      .filter((w) => w.source?.["main.ts"] || w.source?.["main.js"])
      .map(async (w) => ({
        id: w.id,
        title: w.title,
        source: w.source,
        context: await buildWidgetContext(snapshot, lessonId, w.contextKeys),
      })),
  );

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
    widgets,
    figures: (lesson.figures ?? []).map((f) => ({
      id: f.id,
      title: f.title,
      caption: f.caption,
      src: `/api/figure/${courseId}/${version}/${encodeURIComponent(f.id)}`,
    })),
    images: (lesson.images ?? []).map((img) => ({
      id: img.id,
      src: `/api/media/${courseId}/${version}/${img.file}`,
      width: img.width,
      height: img.height,
      alt: img.alt,
      description: img.description,
      credit: img.credit,
    })),
    narration: await narrationFor(courseId, version, lesson),
    checkpoint: checkpointFor(found),
    checks: await savedChecks(learner.id, courseId, version, lessonId),
    prevId: i > 0 ? (flat[i - 1] ?? null) : null,
    nextId: i >= 0 && i < flat.length - 1 ? (flat[i + 1] ?? null) : null,
  };
}

/** The phase's checkpoint, when this is the phase's last lesson and it has questions. */
function checkpointFor(found: ReturnType<typeof findLesson>): CheckpointView | null {
  if (!found || found.phase.lessons.at(-1)?.id !== found.lesson.id) return null;
  const questions = checkpointQuestions(found.phase.quiz);
  return questions.length ? { phaseTitle: found.phase.title, questions } : null;
}
