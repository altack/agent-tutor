import { and, desc, eq, inArray, or } from "drizzle-orm";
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
  /** A course build, or audio recorded for some of its lessons. */
  job: "build" | "narrate";
  /** For audio: what was recorded ("Chapter 2: Signals", or "3 recordings"). */
  detail: string | null;
  courseId: string;
  courseName: string;
  courseSlug: string;
  version: string | null;
  /** ISO string - Date objects do not survive the server/client boundary well. */
  at: string;
  published: boolean;
}

const BATCH_MS = 6 * 60 * 60 * 1000;

export async function recentNotices(userId: string, limit = 8): Promise<Notice[]> {
  const rows = await db
    .select({
      id: buildJobs.id,
      status: buildJobs.status,
      kind: buildJobs.kind,
      scope: buildJobs.scope,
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
        // Audio still recording has its own card in the sidebar; only what
        // finished is news.
        or(
          and(eq(buildJobs.kind, "build"), inArray(buildJobs.status, ["succeeded", "failed", "running", "queued"])),
          and(eq(buildJobs.kind, "narrate"), inArray(buildJobs.status, ["succeeded", "failed"])),
        ),
      ),
    )
    .orderBy(desc(buildJobs.createdAt))
    // Audio jobs fold into one notice per course below, so read past the limit.
    .limit(limit * 4);

  const notices: Notice[] = [];
  const audio = new Map<string, { notice: Notice; labels: string[]; last: string }>();
  for (const r of rows) {
    const at = (r.finished ?? r.created).toISOString();
    const base = {
      courseId: r.courseId,
      courseName: r.courseName,
      courseSlug: r.courseSlug,
      version: r.version,
      at,
      published: r.published,
    };
    if (r.kind === "narrate") {
      // One notice per course for audio, however many chapters it took: the
      // newest outcome leads, and a failure anywhere in the batch shows.
      // A batch is jobs that finished within hours of each other; last
      // week's recordings stay their own notice.
      const seen = audio.get(r.courseId);
      if (seen && new Date(seen.last).getTime() - new Date(at).getTime() < BATCH_MS) {
        seen.last = at;
        seen.labels.push(r.scope?.label ?? "Audio");
        if (r.status === "failed") seen.notice.kind = "failed";
        seen.notice.detail = `${seen.labels.length} recordings`;
        continue;
      }
      const notice: Notice = {
        ...base,
        id: r.id,
        kind: r.status === "succeeded" ? "ready" : "failed",
        job: "narrate",
        detail: r.scope?.label ?? null,
      };
      audio.set(r.courseId, { notice, labels: [r.scope?.label ?? "Audio"], last: at });
      notices.push(notice);
      continue;
    }
    notices.push({
      ...base,
      id: r.id,
      kind: r.status === "succeeded" ? "ready" : r.status === "failed" ? "failed" : "building",
      job: "build",
      detail: null,
    });
  }
  return notices.slice(0, limit);
}
