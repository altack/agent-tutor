import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses } from "@/lib/db/schema";

/**
 * Ownership and slugs.
 *
 * Deliberately free of filesystem imports. Almost every Studio page needs
 * `ownedCourse` and nothing else; when this lived alongside the upload writer,
 * importing it dragged `node:fs` and an env-resolved upload path into the
 * module graph of pages that never touch a file, which made the build trace
 * the whole project.
 */

/** Ownership is a query predicate, never a fetch followed by an `if`. */
export async function ownedCourse(courseId: string, userId: string) {
  const course = await db.query.courses.findFirst({
    where: and(eq(courses.id, courseId), eq(courses.creatorId, userId)),
  });
  if (!course) throw new Error("course not found");
  return course;
}

/**
 * The version a learner should be served, according to the database.
 *
 * The counterpart to `currentVersion` in ./snapshot, which lists the directory.
 * Callers that have no session to pin to must come here instead: a snapshot
 * directory survives the deletion of every row that referenced it, and reading
 * the newest one off disk serves a course that no longer exists.
 */
export async function publishedVersion(courseId: string): Promise<string | null> {
  const course = await db.query.courses.findFirst({
    where: eq(courses.id, courseId),
    columns: { currentVersion: true },
  });
  return course?.currentVersion ?? null;
}

/** Slugs are derived from creator text, so they are sanitised, not trusted. */
export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

/** Find a free slug, giving up rather than looping forever. */
export async function freeSlug(base: string): Promise<string | null> {
  const root = slugify(base) || "course";
  let slug = root;
  for (let i = 2; await db.query.courses.findFirst({ where: eq(courses.slug, slug) }); i++) {
    slug = `${root}-${i}`;
    if (i > 50) return null;
  }
  return slug;
}
