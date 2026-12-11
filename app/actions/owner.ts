"use server";

import { revalidatePath } from "next/cache";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { buildJobs, courses } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";

/**
 * What a course's owner can do to it outside a build: watch the build, and
 * list or unlist the course. Courses are made in Create; there is no separate
 * workspace.
 *
 * Nothing here writes a snapshot. The app mounts `snapshots/` read-only and
 * only the builder writes them (§16.2).
 */

/** Polled by the build page so progress appears without a manual refresh. */
export async function latestBuild(courseId: string) {
  const user = await requireUser();
  await ownedCourse(courseId, user.id);
  // Builds only: audio jobs share the table and have their own status.
  const job = await db.query.buildJobs.findFirst({
    where: and(eq(buildJobs.courseId, courseId), eq(buildJobs.kind, "build")),
    orderBy: desc(buildJobs.createdAt),
  });
  if (!job) return null;
  return {
    id: job.id,
    status: job.status,
    version: job.version,
    log: job.log,
    narrate: job.narrate,
    createdAt: job.createdAt.toISOString(),
  };
}

/** List the course in Explore, or take it out. Unlisting deletes nothing. */
export async function setPublished(courseId: string, published: boolean): Promise<void> {
  const user = await requireUser();
  const course = await ownedCourse(courseId, user.id);
  if (published && !course.currentVersion) {
    throw new Error("build the course before publishing it");
  }
  await db
    .update(courses)
    .set({
      published,
      publishedAt: published ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(courses.id, courseId));
  revalidatePath("/courses");
  revalidatePath(`/courses/${course.slug}`);
  revalidatePath("/dashboard");
}
