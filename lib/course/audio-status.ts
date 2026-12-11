import { promises as fs } from "node:fs";
import path from "node:path";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { buildJobs, courses } from "@/lib/db/schema";
import { loadSnapshot } from "./snapshot";
import { audioJobView, courseAudio, type AudioJobView, type CourseAudio } from "./audio-jobs";

/**
 * Audio status read from what exists: the MP3s in the course's current
 * version, and its narrate jobs. Server only; the shapes are in ./audio-jobs.
 */

/** Lessons whose audio ships in this version directory. */
export async function narratedLessons(dir: string): Promise<Set<number>> {
  try {
    const files = await fs.readdir(path.join(dir, "narration"));
    return new Set(files.map((f) => /^(\d+)\.mp3$/.exec(f)?.[1]).filter(Boolean).map(Number));
  } catch {
    return new Set();
  }
}

/** Enough history to explain the newest failure of any lesson. */
const JOB_HISTORY = 200;

export async function loadCourseAudio(courseId: string, version: string): Promise<CourseAudio | null> {
  const snapshot = await loadSnapshot(courseId, version).catch(() => null);
  if (!snapshot) return null;
  const [narrated, jobs] = await Promise.all([
    narratedLessons(snapshot.dir),
    db
      .select({
        id: buildJobs.id,
        status: buildJobs.status,
        scope: buildJobs.scope,
        progress: buildJobs.progress,
        log: buildJobs.log,
        createdAt: buildJobs.createdAt,
      })
      .from(buildJobs)
      .where(and(eq(buildJobs.courseId, courseId), eq(buildJobs.kind, "narrate")))
      .orderBy(desc(buildJobs.createdAt))
      .limit(JOB_HISTORY),
  ]);
  return courseAudio({
    phases: snapshot.phases.map((p) => ({
      id: p.id,
      title: p.title,
      lessons: p.lessons.map((l) => ({ id: l.id, title: l.title })),
    })),
    narrated,
    jobs,
  });
}

export interface AudioActivity {
  courseId: string;
  courseName: string;
  courseSlug: string;
  /** The job recording now, if one is. */
  running: AudioJobView | null;
  /** Jobs waiting behind it on this course. */
  waiting: number;
}

/** Audio being recorded for courses this person asked for, newest course first. */
export async function audioActivity(userId: string): Promise<AudioActivity[]> {
  const rows = await db
    .select({
      id: buildJobs.id,
      status: buildJobs.status,
      scope: buildJobs.scope,
      progress: buildJobs.progress,
      log: buildJobs.log,
      createdAt: buildJobs.createdAt,
      courseId: courses.id,
      courseName: courses.name,
      courseSlug: courses.slug,
    })
    .from(buildJobs)
    .innerJoin(courses, eq(courses.id, buildJobs.courseId))
    .where(
      and(
        eq(buildJobs.requestedBy, userId),
        eq(buildJobs.kind, "narrate"),
        inArray(buildJobs.status, ["queued", "running"]),
      ),
    )
    .orderBy(buildJobs.createdAt);

  const byCourse = new Map<string, AudioActivity>();
  for (const row of rows) {
    const entry = byCourse.get(row.courseId) ?? {
      courseId: row.courseId,
      courseName: row.courseName,
      courseSlug: row.courseSlug,
      running: null,
      waiting: 0,
    };
    if (row.status === "running" && !entry.running) entry.running = audioJobView(row, 0);
    else entry.waiting++;
    byCourse.set(row.courseId, entry);
  }
  // Recording first, then whatever is only waiting.
  return [...byCourse.values()].sort((a, b) => Number(Boolean(b.running)) - Number(Boolean(a.running)));
}
