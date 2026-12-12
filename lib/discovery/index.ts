import { and, desc, eq, ilike, inArray, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses, enrollments, progress, sessions, users } from "@/lib/db/schema";

/**
 * Discovery queries.
 *
 * The marketplace had no search at all; this adds the honest version of it -
 * case-insensitive matching over name, description and tags, ordered by
 * recency. It is not ranked and does not pretend to be. When there is enough
 * traffic to rank against, that belongs in the database, not in a scorer here.
 */

export interface CourseCard {
  id: string;
  slug: string;
  name: string;
  description: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  tags: string[];
  totalLessons: number;
  totalPhases: number;
  estimatedHours: number | null;
  price: number;
  creatorName: string;
  publishedAt: string | null;
}

const CARD = {
  id: courses.id,
  slug: courses.slug,
  name: courses.name,
  description: courses.description,
  difficulty: courses.difficulty,
  tags: courses.tags,
  totalLessons: courses.totalLessons,
  totalPhases: courses.totalPhases,
  estimatedHours: courses.estimatedHours,
  price: courses.price,
  creatorName: users.name,
  publishedAt: courses.publishedAt,
};

type Row = {
  id: string;
  slug: string;
  name: string;
  description: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  tags: string[];
  totalLessons: number;
  totalPhases: number;
  estimatedHours: number | null;
  price: number;
  creatorName: string;
  publishedAt: Date | null;
};

const toCard = (r: Row): CourseCard => ({
  ...r,
  publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
});

export interface BrowseArgs {
  q?: string;
  difficulty?: string;
  tag?: string;
  sort?: "new" | "short" | "long";
  limit?: number;
  excludeIds?: string[];
}

export async function browseCourses(args: BrowseArgs = {}): Promise<CourseCard[]> {
  const { q, difficulty, tag, sort = "new", limit = 60, excludeIds = [] } = args;

  const filters = [eq(courses.published, true)];

  if (q && q.trim()) {
    const term = `%${q.trim().replace(/[%_]/g, (m) => `\\${m}`)}%`;
    const match = or(
      ilike(courses.name, term),
      ilike(courses.description, term),
      // tags is jsonb; cast to text so a tag match is reachable without a
      // lateral join for what is a coarse filter.
      sql`${courses.tags}::text ilike ${term}`,
    );
    if (match) filters.push(match);
  }

  if (difficulty === "beginner" || difficulty === "intermediate" || difficulty === "advanced") {
    filters.push(eq(courses.difficulty, difficulty));
  }

  if (tag && tag.trim()) {
    filters.push(sql`${courses.tags} @> ${JSON.stringify([tag.trim()])}::jsonb`);
  }

  if (excludeIds.length) filters.push(notInArray(courses.id, excludeIds));

  const order =
    sort === "short"
      ? sql`coalesce(${courses.estimatedHours}, 999) asc`
      : sort === "long"
        ? sql`coalesce(${courses.estimatedHours}, 0) desc`
        : desc(courses.publishedAt);

  const rows = await db
    .select(CARD)
    .from(courses)
    .innerJoin(users, eq(users.id, courses.creatorId))
    .where(and(...filters))
    .orderBy(order)
    .limit(limit);

  return rows.map(toCard);
}

export interface ResumeCard extends CourseCard {
  done: number;
  currentLesson: number;
  runningExample: string | null;
  lastSessionAt: string;
  /** The course has a newer version than the one the learner was on: they move to it on their next visit. */
  updated: boolean;
}

/** Courses the learner is enrolled in, most recently touched first. */
export async function continueLearning(userId: string, limit = 6): Promise<ResumeCard[]> {
  const rows = await db
    .select({
      ...CARD,
      completed: progress.completedLessons,
      currentLesson: progress.currentLesson,
      runningExample: progress.runningExample,
      lastSessionAt: progress.lastSessionAt,
      latest: courses.currentVersion,
      progressVersion: progress.version,
      sessionVersion: sessions.snapshotVersion,
    })
    .from(enrollments)
    .innerJoin(courses, eq(courses.id, enrollments.courseId))
    .innerJoin(users, eq(users.id, courses.creatorId))
    .leftJoin(
      progress,
      and(eq(progress.courseId, enrollments.courseId), eq(progress.learnerId, userId)),
    )
    .leftJoin(
      sessions,
      and(eq(sessions.courseId, enrollments.courseId), eq(sessions.learnerId, userId), eq(sessions.status, "active")),
    )
    .where(and(eq(enrollments.learnerId, userId), eq(enrollments.status, "active")))
    .orderBy(desc(progress.lastSessionAt))
    .limit(limit);

  return rows.map((r) => ({
    ...toCard(r),
    done: r.completed?.length ?? 0,
    currentLesson: r.currentLesson ?? 1,
    runningExample: r.runningExample ?? null,
    lastSessionAt: (r.lastSessionAt ?? new Date(0)).toISOString(),
    updated: Boolean(r.latest && (r.sessionVersion ?? r.progressVersion) && (r.sessionVersion ?? r.progressVersion) !== r.latest),
  }));
}

export interface TagCount {
  tag: string;
  count: number;
}

/** Real tag counts over published courses. No invented taxonomy. */
export async function topTags(limit = 8): Promise<TagCount[]> {
  const rows = await db.execute<{ tag: string; count: string }>(sql`
    select t.tag as tag, count(*)::text as count
    from ${courses} c
    cross join lateral jsonb_array_elements_text(c.tags) as t(tag)
    where c.published = true
    group by t.tag
    order by count(*) desc, t.tag asc
    limit ${limit}
  `);

  const list = Array.isArray(rows) ? rows : ((rows as { rows?: unknown[] }).rows ?? []);
  return (list as { tag: string; count: string }[]).map((r) => ({
    tag: r.tag,
    count: Number(r.count),
  }));
}

/** Courses the learner already has, so discovery does not re-offer them. */
export async function enrolledIds(userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: enrollments.courseId })
    .from(enrollments)
    .where(and(eq(enrollments.learnerId, userId), eq(enrollments.status, "active")));
  return rows.map((r) => r.id);
}

/** Draft or building courses this person owns, for the learner home. */
export async function ownDrafts(userId: string, limit = 4) {
  const rows = await db
    .select({
      id: courses.id,
      slug: courses.slug,
      name: courses.name,
      published: courses.published,
      currentVersion: courses.currentVersion,
      totalLessons: courses.totalLessons,
      updatedAt: courses.updatedAt,
    })
    .from(courses)
    .where(and(eq(courses.creatorId, userId), eq(courses.published, false)))
    .orderBy(desc(courses.updatedAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() }));
}

export async function coursesByIds(ids: string[]): Promise<CourseCard[]> {
  if (!ids.length) return [];
  const rows = await db
    .select(CARD)
    .from(courses)
    .innerJoin(users, eq(users.id, courses.creatorId))
    .where(inArray(courses.id, ids));
  return rows.map(toCard);
}
