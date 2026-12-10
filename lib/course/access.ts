/**
 * Who may read a course version's files (figures, narration) outside the
 * lesson body. Mirrors `fetchLesson`: an enrolled learner may read the version
 * their session is pinned to or the published one; the course's creator may
 * read any version of their own course.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { enrollments, sessions } from "@/lib/db/schema";
import { ownedCourse, publishedVersion } from "@/lib/course/owner";

export async function mayReadVersion(userId: string, courseId: string, version: string): Promise<boolean> {
  if (await ownedCourse(courseId, userId).catch(() => null)) return true;

  const enrolled = await db.query.enrollments.findFirst({
    where: and(
      eq(enrollments.learnerId, userId),
      eq(enrollments.courseId, courseId),
      eq(enrollments.status, "active"),
    ),
  });
  if (!enrolled) return false;

  const active = await db.query.sessions.findFirst({
    where: and(
      eq(sessions.learnerId, userId),
      eq(sessions.courseId, courseId),
      eq(sessions.status, "active"),
    ),
  });
  return version === active?.snapshotVersion || version === (await publishedVersion(courseId));
}
