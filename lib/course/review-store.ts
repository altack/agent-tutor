/**
 * Reviews in the database: open, append, close, read back with the chain
 * verified. The chain itself is in ./review-log.ts.
 *
 * Writes come from the builder only. Reads are for the course's owner only: a
 * review is for the people who made the course. No page reads it since Studio
 * was removed.
 */
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { courseReviewEvents, courseReviews, type CourseReview, type ReviewSummary } from "@/lib/db/schema";
import type { ReviewStanding } from "./build-log";
import { ReviewLog, verifyChain, type ChainCheck, type ChainedEvent } from "./review-log";

export async function openReview(input: {
  courseId: string;
  buildJobId: string | null;
  reviewerModel: string;
  authorModel: string;
}): Promise<ReviewLog> {
  const [row] = await db
    .insert(courseReviews)
    .values({
      courseId: input.courseId,
      buildJobId: input.buildJobId,
      reviewerModel: input.reviewerModel,
      authorModel: input.authorModel,
      // From this process's clock, like finishedAt. The column default is the
      // database's now(), which a timestamp without time zone stores in the
      // server's zone and reads back as if it were UTC.
      startedAt: new Date(),
    })
    .returning({ id: courseReviews.id });
  const log = new ReviewLog(row!.id, {
    insert: async (e) => {
      await db.insert(courseReviewEvents).values(e);
    },
  });
  await log.append({
    actor: "host",
    kind: "opened",
    payload: { courseId: input.courseId, buildJobId: input.buildJobId, reviewerModel: input.reviewerModel, authorModel: input.authorModel },
  });
  return log;
}

/**
 * Seal a review: the last event says how it ended, and the row keeps that
 * event's hash, so a trail cut short is detectable.
 */
export async function closeReview(
  log: ReviewLog,
  outcome: {
    status: "passed" | "needs_attention" | "failed";
    summary: ReviewSummary | null;
    version: string | null;
    usage?: unknown;
    reason?: string;
  },
): Promise<void> {
  await log.settled().catch(() => {});
  await log.append({
    actor: "host",
    kind: "closed",
    payload: {
      status: outcome.status,
      summary: outcome.summary,
      version: outcome.version,
      usage: outcome.usage ?? null,
      ...(outcome.reason ? { reason: outcome.reason } : {}),
    },
  });
  await db
    .update(courseReviews)
    .set({
      status: outcome.status,
      summary: outcome.summary,
      version: outcome.version,
      headHash: log.head,
      eventCount: log.count,
      finishedAt: new Date(),
    })
    .where(eq(courseReviews.id, log.reviewId));
}

export interface LoadedReview {
  review: CourseReview;
  events: ChainedEvent[];
  check: ChainCheck;
}

/**
 * Where a build's review stands now. Each lesson counts from its latest
 * published review since that build, so lessons reviewed again later (builder
 * review <course> <lessons>) count from that review. Reviews from before the
 * build were about lessons it replaced and do not count.
 */
export async function reviewStanding(courseId: string, buildJobId: string): Promise<ReviewStanding | null> {
  const reviews = await db.query.courseReviews.findMany({
    where: eq(courseReviews.courseId, courseId),
    orderBy: asc(courseReviews.startedAt),
  });
  const start = reviews.findIndex((r) => r.buildJobId === buildJobId);
  const counted = start < 0 ? [] : reviews.slice(start).filter((r) => r.version !== null);
  if (!counted.length) return null;

  const closed = await db
    .select({ reviewId: courseReviewEvents.reviewId, lessonId: courseReviewEvents.lessonId, payload: courseReviewEvents.payload })
    .from(courseReviewEvents)
    .where(and(inArray(courseReviewEvents.reviewId, counted.map((r) => r.id)), eq(courseReviewEvents.kind, "lesson-closed")));
  const order = new Map(counted.map((r, i) => [r.id, i]));
  const latest = new Map<number, { at: number; counts: Record<string, number> }>();
  for (const e of closed) {
    const p = e.payload as { reviewed?: boolean; counts?: Record<string, number> };
    if (e.lessonId === null || !p.reviewed || !p.counts) continue;
    const at = order.get(e.reviewId) ?? -1;
    if ((latest.get(e.lessonId)?.at ?? -1) <= at) latest.set(e.lessonId, { at, counts: p.counts });
  }
  const sum = (k: string) => [...latest.values()].reduce((n, l) => n + (l.counts[k] ?? 0), 0);
  const settled = sum("fixed") + sum("upheld");
  const unresolved = sum("unresolved") + sum("open");
  return { findings: settled + unresolved, settled, unresolved };
}

/** The newest reviews of a course, without their events. */
export async function listReviews(courseId: string, limit = 10): Promise<CourseReview[]> {
  return db.query.courseReviews.findMany({
    where: eq(courseReviews.courseId, courseId),
    orderBy: desc(courseReviews.startedAt),
    limit,
  });
}

/** One review with its whole trail, verified. Scoped to the course so an id from elsewhere reads nothing. */
export async function loadReview(courseId: string, reviewId: string): Promise<LoadedReview | null> {
  const review = await db.query.courseReviews.findFirst({
    where: and(eq(courseReviews.id, reviewId), eq(courseReviews.courseId, courseId)),
  });
  if (!review) return null;
  const rows = await db.query.courseReviewEvents.findMany({
    where: eq(courseReviewEvents.reviewId, reviewId),
    orderBy: asc(courseReviewEvents.seq),
  });
  const events: ChainedEvent[] = rows.map((r) => ({
    reviewId: r.reviewId,
    seq: r.seq,
    at: r.at,
    actor: r.actor as ChainedEvent["actor"],
    kind: r.kind,
    lessonId: r.lessonId,
    findingId: r.findingId,
    payload: r.payload,
    prevHash: r.prevHash,
    hash: r.hash,
  }));
  return { review, events, check: verifyChain(events, review.headHash) };
}
