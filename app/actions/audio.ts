"use server";

import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { buildJobs } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { scopeLabel, type CourseAudio, type NarrationScope } from "@/lib/course/audio-jobs";
import { audioActivity, loadCourseAudio, type AudioActivity } from "@/lib/course/audio-status";

/**
 * Audio on demand, for a course's owner: record a chapter or one lesson, or
 * every chapter still without it. Each request is a narrate job the builder
 * takes in turn (builder/index.ts), so leaving the page cancels nothing.
 */

const Uuid = z.uuid();
const Target = z.object({
  courseId: Uuid,
  phaseId: z.string().min(1).max(200),
  lessonId: z.number().int().positive().optional(),
});

async function ownedVersion(courseId: string) {
  const user = await requireUser();
  const course = await ownedCourse(courseId, user.id);
  if (!course.currentVersion) throw new Error("build the course before adding audio");
  return { user, course, version: course.currentVersion };
}

export async function getCourseAudio(courseId: string): Promise<CourseAudio | null> {
  const { version } = await ownedVersion(Uuid.parse(courseId));
  return loadCourseAudio(courseId, version);
}

/** A whole chapter, or one lesson of it. Lessons with audio, or already on their way, are left out. */
export async function queueAudio(input: unknown): Promise<CourseAudio | null> {
  const { courseId, phaseId, lessonId } = Target.parse(input);
  const { user, version } = await ownedVersion(courseId);
  const status = await loadCourseAudio(courseId, version);
  if (!status) throw new Error("the course's files are missing");

  const index = status.chapters.findIndex((c) => c.id === phaseId);
  const chapter = status.chapters[index];
  if (!chapter) throw new Error("no such chapter");
  const wanted = chapter.lessons.filter(
    (l) => (lessonId === undefined || l.id === lessonId) && (l.state === "none" || l.state === "failed"),
  );
  if (wanted.length === 0) return status;

  const lesson = lessonId === undefined ? undefined : wanted[0];
  const scope: NarrationScope = {
    phaseId,
    phaseTitle: chapter.title,
    lessonIds: wanted.map((l) => l.id),
    label: scopeLabel({ index: index + 1, title: chapter.title }, lesson),
  };
  await db.insert(buildJobs).values({ courseId, requestedBy: user.id, kind: "narrate", scope });
  return loadCourseAudio(courseId, version);
}

/** One job per chapter that still has lessons without audio, in chapter order. */
export async function queueAllAudio(courseId: string): Promise<CourseAudio | null> {
  const { user, version } = await ownedVersion(Uuid.parse(courseId));
  const status = await loadCourseAudio(courseId, version);
  if (!status) throw new Error("the course's files are missing");

  const at = Date.now();
  const rows = status.chapters
    .map((chapter, index) => ({ chapter, index, lessons: chapter.lessons.filter((l) => l.state === "none" || l.state === "failed") }))
    .filter((c) => c.lessons.length > 0)
    .map(({ chapter, index, lessons }, i) => ({
      courseId,
      requestedBy: user.id,
      kind: "narrate" as const,
      scope: {
        phaseId: chapter.id,
        phaseTitle: chapter.title,
        lessonIds: lessons.map((l) => l.id),
        label: scopeLabel({ index: index + 1, title: chapter.title }),
      },
      // Distinct times, so the queue takes the chapters in order.
      createdAt: new Date(at + i),
    }));
  if (rows.length === 0) return status;
  await db.insert(buildJobs).values(rows);
  return loadCourseAudio(courseId, version);
}

/** Take a job out of the line. One already recording finishes. */
export async function cancelAudio(courseId: string, jobId: string): Promise<CourseAudio | null> {
  const { version } = await ownedVersion(Uuid.parse(courseId));
  await db
    .delete(buildJobs)
    .where(
      and(
        eq(buildJobs.id, Uuid.parse(jobId)),
        eq(buildJobs.courseId, courseId),
        eq(buildJobs.kind, "narrate"),
        inArray(buildJobs.status, ["queued"]),
      ),
    );
  return loadCourseAudio(courseId, version);
}

/** For the sidebar: everything this person has recording or waiting. */
export async function getAudioActivity(): Promise<AudioActivity[]> {
  const user = await requireUser();
  return audioActivity(user.id);
}
