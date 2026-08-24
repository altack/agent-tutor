import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { buildJobs, courses } from "@/lib/db/schema";

/**
 * Notices.
 *
 * There is no notifications table and inventing one would mean a migration for
 * something the database already knows: a build job that finished is exactly
 * the event a creator or a learner is waiting on. So this derives notices from
 * `build_jobs` rather than duplicating them into a second store that could
 * disagree with it.
 *
 * Read state deliberately lives in the browser (see NoticeMenu). The server has
 * no honest answer to "has this person seen it", and a `seen_at` column would
 * be a schema change in service of a badge.
 */

export interface Notice {
  id: string;
  kind: "ready" | "failed" | "building";
  courseId: string;
  courseName: string;
  courseSlug: string;
  version: string | null;
  /** ISO string - Date objects do not survive the server/client boundary well. */
  at: string;
  published: boolean;
}

export async function recentNotices(userId: string, limit = 8): Promise<Notice[]> {
  const rows = await db
    .select({
      id: buildJobs.id,
      status: buildJobs.status,
      version: buildJobs.version,
      created: buildJobs.createdAt,
      finished: buildJobs.finishedAt,
      courseId: courses.id,
      courseName: courses.name,
      courseSlug: courses.slug,
      published: courses.published,
    })
    .from(buildJobs)
    .innerJoin(courses, eq(courses.id, buildJobs.courseId))
    .where(
      and(
        eq(buildJobs.requestedBy, userId),
        inArray(buildJobs.status, ["succeeded", "failed", "running", "queued"]),
      ),
    )
    .orderBy(desc(buildJobs.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    id: r.id,
    kind: r.status === "succeeded" ? "ready" : r.status === "failed" ? "failed" : "building",
    courseId: r.courseId,
    courseName: r.courseName,
    courseSlug: r.courseSlug,
    version: r.version,
    at: (r.finished ?? r.created).toISOString(),
    published: r.published,
  }));
}
