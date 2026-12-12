/**
 * Database schema (§12.1), with three corrections the blueprint's listing needs
 * before it will actually run:
 *
 *  1. `session_messages` did not exist in §12.1, but §9.1's agent loop rebuilds
 *     `messages[]` from it on every turn. Without it there is no conversation.
 *  2. `course_snapshots.s3Key` is stale. §11.3 moved snapshots to the server
 *     filesystem; the column is now the version directory path.
 *  3. `auth_sessions` is new — §12.1 named cookie auth but modelled no table for
 *     it. It is deliberately NOT the `sessions` table: that one is the *tutor*
 *     session, and conflating a login with a learning session would pin a
 *     snapshot version to a browser cookie.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import type Anthropic from "@anthropic-ai/sdk";
import type { SourceManifest } from "@/lib/course/types";
import type { VersionChanges } from "@/lib/course/changes";
import type { NarrationProgress, NarrationScope } from "@/lib/course/audio-jobs";
import type { RepoSourceDetail } from "@/lib/course/repo/url";
import type { Dossier } from "@/lib/course/repo/dossier";

// --- Enums ------------------------------------------------------------------

export const difficultyEnum = pgEnum("difficulty", [
  "beginner",
  "intermediate",
  "advanced",
]);

export const sessionStatusEnum = pgEnum("session_status", [
  "active",
  "paused",
  "completed",
  "destroyed",
]);

export const enrollmentStatusEnum = pgEnum("enrollment_status", [
  "active",
  "completed",
  "dropped",
]);

export const buildStatusEnum = pgEnum("build_status", [
  // The app is still copying the course's repository (lib/course/repo). The
  // builder never claims a job in this state; the copy queues it.
  "fetching",
  "queued",
  "running",
  "succeeded",
  "failed",
]);

/** A job builds a whole course, or records audio for some of its lessons. */
export const jobKindEnum = pgEnum("job_kind", ["build", "narrate"]);

export const reviewStatusEnum = pgEnum("review_status", [
  "running",
  // Every finding was fixed or answered with proof.
  "passed",
  // Something is still open, or a lesson could not be reviewed: a human
  // should read it.
  "needs_attention",
  // The review itself broke (the build failed around it).
  "failed",
]);

export const messageRoleEnum = pgEnum("message_role", [
  "user",
  "assistant",
  // The layer-4 volatile-state channel (§9.3). Persisted for auditability, but
  // NEVER replayed into history — it is rebuilt fresh from `progress` on every
  // turn, because a stale state line inside the cached prefix is exactly the
  // bug the layering exists to prevent.
  "system",
]);

// --- Users ------------------------------------------------------------------

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  // scrypt, stored as `salt:hash` hex. Null for OAuth-only accounts (Phase 1).
  passwordHash: text("password_hash"),
  avatarUrl: text("avatar_url"),
  role: varchar("role", { length: 20 }).notNull().default("learner"),
  // "learner" | "creator" | "admin"
  stripeCustomerId: varchar("stripe_customer_id", { length: 255 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// --- Auth sessions (cookie to user) -----------------------------------------

export const authSessions = pgTable(
  "auth_sessions",
  {
    // SHA-256 of the cookie value. The raw token is never stored, so a database
    // read cannot be replayed as a login.
    tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (t) => [index("auth_sessions_user_idx").on(t.userId)],
);

// --- Courses ----------------------------------------------------------------

export const courses = pgTable("courses", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description").notNull(),
  creatorId: uuid("creator_id")
    .notNull()
    .references(() => users.id),
  currentVersion: varchar("current_version", { length: 50 }),
  difficulty: difficultyEnum("difficulty").notNull(),
  language: varchar("language", { length: 10 }).notNull().default("en"),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  estimatedHours: integer("estimated_hours"),
  totalLessons: integer("total_lessons").notNull().default(0),
  totalPhases: integer("total_phases").notNull().default(0),
  price: integer("price_cents").notNull().default(0), // 0 = free
  published: boolean("published").notNull().default(false),
  publishedAt: timestamp("published_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// --- Course sources (raw materials from the creator) ------------------------

export const courseSources = pgTable(
  "course_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 20 }).notNull(),
    // "markdown" | "pdf" | "url" | "git" | "text" | "transcript"
    uri: text("uri").notNull(), // URL, filesystem path, or repo URL
    title: varchar("title", { length: 255 }),
    contentHash: varchar("content_hash", { length: 64 }),
    /** On a repository: the branch and folder asked for, and the commit copied. */
    detail: jsonb("detail").$type<RepoSourceDetail>(),
    addedAt: timestamp("added_at").notNull().defaultNow(),
    lastFetchedAt: timestamp("last_fetched_at"),
  },
  (t) => [index("course_sources_course_idx").on(t.courseId)],
);

// --- Course snapshots (immutable published versions) ------------------------

export const courseSnapshots = pgTable(
  "course_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    version: varchar("version", { length: 50 }).notNull(),
    // Was `s3_key`. Snapshots live on the server filesystem now (§11.3): this
    // is the version directory, relative to SNAPSHOT_ROOT.
    snapshotPath: text("snapshot_path").notNull(),
    // Digest over manifest.json. A snapshot directory is never mutated after
    // its manifest lands, so a changed digest means tampering, not an update.
    manifestDigest: varchar("manifest_digest", { length: 64 }),
    lessonCount: integer("lesson_count").notNull(),
    phaseCount: integer("phase_count").notNull(),
    sourceManifest: jsonb("source_manifest").$type<SourceManifest>().notNull(),
    // What changed since the version learners were served before this one,
    // and where each lesson came from (lib/course/changes). Null for a first
    // version or a draft.
    changes: jsonb("changes").$type<VersionChanges>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("course_snapshots_version_idx").on(t.courseId, t.version)],
);

// --- Build jobs -------------------------------------------------------------

/**
 * The handoff between the app and the builder.
 *
 * The app cannot build a course itself: it mounts `snapshots/` read-only, and
 * that asymmetry is the whole isolation invariant (§8.5, §16.2). So publishing
 * is a request, not a call — the app enqueues here and the builder process,
 * which is the only thing with write access, picks the row up.
 *
 * That also means a build survives an app restart, and a runaway build cannot
 * take a web request down with it.
 */
export const buildJobs = pgTable(
  "build_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: buildStatusEnum("status").notNull().default("queued"),
    /** Version the build produced, once it has one. */
    version: varchar("version", { length: 50 }),
    log: text("log"),
    /** Free-text steer from the creator, folded into the builder's prompt. */
    instructions: text("instructions"),
    kind: jobKindEnum("kind").notNull().default("build"),
    /** On a build: queue audio for every chapter once the course is published. */
    narrate: boolean("narrate").notNull().default(false),
    /** The creator lets the review's author read the web to fill gaps in the sources. */
    webLookup: boolean("web_lookup").notNull().default(false),
    /** On a narrate job: which lessons, and the chapter they sit in. */
    scope: jsonb("scope").$type<NarrationScope>(),
    /** On a narrate job: where each lesson is, written as it moves. */
    progress: jsonb("progress").$type<NarrationProgress>(),
    /** On a build from a repository: the checked fact sheet the explorer wrote. */
    dossier: jsonb("dossier").$type<Dossier>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [index("build_jobs_status_idx").on(t.status, t.createdAt)],
);

// --- Course reviews ---------------------------------------------------------

/**
 * One adversarial review of a build (lib/course/course-review.ts): a reviewer
 * agent attacks every lesson, the author agent fixes or challenges with proof,
 * and the reviewer rules, until nothing is open.
 *
 * Read by humans only, the course's owner (no page shows it since Studio was
 * removed); learners never see it and the tutor never reads it.
 */
export const courseReviews = pgTable(
  "course_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    buildJobId: uuid("build_job_id").references(() => buildJobs.id, { onDelete: "set null" }),
    /** The version the reviewed lessons were published as, once they were. */
    version: varchar("version", { length: 50 }),
    status: reviewStatusEnum("status").notNull().default("running"),
    reviewerModel: varchar("reviewer_model", { length: 64 }).notNull(),
    authorModel: varchar("author_model", { length: 64 }).notNull(),
    /** Counts at close, for lists. The events are the record. */
    summary: jsonb("summary").$type<ReviewSummary>(),
    /**
     * Hash of the last event, written at close. The chain proves no event was
     * altered or removed from the middle; this proves none was cut off the end.
     */
    headHash: varchar("head_hash", { length: 64 }),
    eventCount: integer("event_count").notNull().default(0),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [index("course_reviews_course_idx").on(t.courseId, t.startedAt)],
);

/**
 * The review's audit trail: append-only and hash-chained.
 *
 * Each row's `hash` is sha256 over the previous row's hash and a canonical
 * encoding of this row (lib/course/review-log.ts), so changing, removing or
 * reordering any event breaks every hash after it, and `verifyChain` says
 * where. Nothing updates or deletes these rows except the course's own
 * deletion.
 *
 * `at` is the ISO string that was hashed, kept as text so it reads back
 * byte-for-byte; a timestamp column would round-trip through a time zone.
 */
export const courseReviewEvents = pgTable(
  "course_review_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reviewId: uuid("review_id")
      .notNull()
      .references(() => courseReviews.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    at: varchar("at", { length: 32 }).notNull(),
    /** reviewer | author | host, and later human (feedback, after the review). */
    actor: varchar("actor", { length: 16 }).notNull(),
    kind: varchar("kind", { length: 32 }).notNull(),
    lessonId: integer("lesson_id"),
    findingId: varchar("finding_id", { length: 32 }),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    prevHash: varchar("prev_hash", { length: 64 }).notNull(),
    hash: varchar("hash", { length: 64 }).notNull(),
  },
  (t) => [uniqueIndex("course_review_events_seq_idx").on(t.reviewId, t.seq)],
);

export interface ReviewSummary {
  lessons: number;
  findings: number;
  fixed: number;
  upheld: number;
  unresolved: number;
  /** Lessons the review could not complete (a model error), published unreviewed. */
  unreviewed: number;
  rounds: number;
}

// --- Enrollments ------------------------------------------------------------

export const enrollments = pgTable(
  "enrollments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    learnerId: uuid("learner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    status: enrollmentStatusEnum("status").notNull().default("active"),
    enrolledAt: timestamp("enrolled_at").notNull().defaultNow(),
    completedAt: timestamp("completed_at"),
  },
  (t) => [
    uniqueIndex("enrollments_learner_course_idx").on(t.learnerId, t.courseId),
  ],
);

// --- Learning progress ------------------------------------------------------

export const progress = pgTable(
  "progress",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    learnerId: uuid("learner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    currentLesson: integer("current_lesson").notNull().default(1),
    currentPhase: integer("current_phase").notNull().default(0),
    completedLessons: jsonb("completed_lessons")
      .$type<number[]>()
      .notNull()
      .default([]),
    skippedLessons: jsonb("skipped_lessons")
      .$type<number[]>()
      .notNull()
      .default([]),
    runningExample: varchar("running_example", { length: 255 }),
    // The course version the lesson ids above belong to. A newer version may
    // number its lessons differently, so they are carried over, not reused.
    version: varchar("version", { length: 32 }),
    notes: jsonb("notes").$type<string[]>().notNull().default([]),
    totalSessions: integer("total_sessions").notNull().default(0),
    totalMinutes: integer("total_minutes").notNull().default(0),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    lastSessionAt: timestamp("last_session_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("progress_learner_course_idx").on(t.learnerId, t.courseId)],
);

// --- Lesson checks ----------------------------------------------------------

/**
 * A learner's finished lesson checks: a course widget (by its id) or the
 * phase checkpoint (`checkpoint`). Kept so a finished check reads as finished
 * after a reload; carried to a newer version with its lesson. The tutor sees
 * none of it unless the learner shares it.
 */
export const lessonChecks = pgTable(
  "lesson_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    learnerId: uuid("learner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    /** The version `lessonId` belongs to. */
    version: varchar("version", { length: 32 }).notNull(),
    lessonId: integer("lesson_id").notNull(),
    checkId: varchar("check_id", { length: 255 }).notNull(),
    /** What the check reported, in order: the widget's answers, or the checkpoint's picks. */
    answers: jsonb("answers").$type<unknown[]>().notNull(),
    /** The check's own summary, such as `{ score, total }`. */
    result: jsonb("result").$type<unknown>(),
    sharedAt: timestamp("shared_at"),
    completedAt: timestamp("completed_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("lesson_checks_learner_idx").on(t.learnerId, t.courseId, t.lessonId, t.checkId)],
);

// --- Exercise submissions ---------------------------------------------------

export const exerciseSubmissions = pgTable(
  "exercise_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    learnerId: uuid("learner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    exerciseId: varchar("exercise_id", { length: 255 }).notNull(),
    code: text("code").notNull(),
    passed: boolean("passed").notNull(),
    testOutput: text("test_output"),
    feedback: text("feedback"), // AI-generated feedback
    // Grader telemetry. The open question left by the sandbox addendum is "is
    // the sandbox even the bottleneck?" — a warm-box exec is 7ms, and a Vitest
    // run over a TS project is plausibly 1-5s. Recording this per submission is
    // how that gets answered with data instead of another spike.
    durationMs: integer("duration_ms"),
    submittedAt: timestamp("submitted_at").notNull().defaultNow(),
  },
  (t) => [
    index("exercise_submissions_learner_idx").on(t.learnerId, t.courseId),
  ],
);

// --- Tutor sessions ---------------------------------------------------------

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    learnerId: uuid("learner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    // Both pinned at session start and never changed mid-session — a model
    // switch or snapshot swap invalidates the entire prompt cache (§9.3).
    model: varchar("model", { length: 64 }).notNull().default("claude-opus-5-5"),
    snapshotVersion: varchar("snapshot_version", { length: 32 }).notNull(),
    status: sessionStatusEnum("status").notNull().default("active"),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    pausedAt: timestamp("paused_at"),
    completedAt: timestamp("completed_at"),
    destroyedAt: timestamp("destroyed_at"),
    tokenCount: integer("token_count").notNull().default(0),
    messageCount: integer("message_count").notNull().default(0),
    // Set when the session was opened to move the learner off an older
    // version: what they had, so the changes since can be shown once.
    updatedFrom: varchar("updated_from", { length: 32 }),
    updateSeenAt: timestamp("update_seen_at"),
  },
  (t) => [
    // Actor addressing, replaced (§9.0). Partial unique: a learner has at most
    // one ACTIVE session per course, and any number of finished ones.
    uniqueIndex("sessions_active_learner_course_idx")
      .on(t.learnerId, t.courseId)
      .where(sql`${t.status} = 'active'`),
  ],
);

// --- Session messages (conversation history) --------------------------------

export const sessionMessages = pgTable(
  "session_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    // Monotonic per session. History MUST replay in this order byte-identically
    // or the prompt cache misses — §9.3's whole premise is a prefix match.
    seq: integer("seq").notNull(),
    role: messageRoleEnum("role").notNull(),
    // Anthropic content blocks, stored verbatim. An assistant turn keeps its
    // tool_use blocks; the matching tool_result user turn is a row of its own.
    // Persisting one without the other 400s the *next* request — the loop bug
    // the caching spike found by actually running it.
    content: jsonb("content")
      .$type<string | Anthropic.ContentBlockParam[]>()
      .notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("session_messages_seq_idx").on(t.sessionId, t.seq)],
);

// --- Analytics events -------------------------------------------------------

export const analyticsEvents = pgTable(
  "analytics_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    learnerId: uuid("learner_id").references(() => users.id, {
      onDelete: "set null",
    }),
    sessionId: uuid("session_id").references(() => sessions.id, {
      onDelete: "cascade",
    }),
    eventType: varchar("event_type", { length: 100 }).notNull(),
    // "lesson_started", "lesson_completed", "lesson_skipped",
    // "exercise_submitted", "exercise_passed", "exercise_failed",
    // "quiz_taken", "session_started", "session_ended",
    // "command_used", "drop_off", "widget_emitted", "widget_interaction"
    payload: jsonb("payload")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("analytics_events_type_idx").on(t.eventType, t.createdAt)],
);

// --- Turn usage (the prompt-cache SLI) --------------------------------------

/**
 * Broken out of `analytics_events` because §16.4 makes cache hit rate a primary
 * SLI and a jsonb payload is a poor thing to alert on. Cache misses are silent —
 * no error, no warning, just a bill — so this table is the only detector.
 *
 * Measured against this course: a 3,549-token stable prefix (tools 1,597 +
 * platform prompt 487 + course layer 1,465). From the first turn onward
 * `cacheReadTokens` is non-zero and `uncachedTokens` sits around 51 — the
 * per-turn state message and nothing else. Hit ratio dips on turns that grow
 * history a lot (a tool round writes its results into the cache) and climbs as
 * the session lengthens.
 *
 * What matters is the floor, not the percentage: reads that stay at ZERO past
 * the first turn mean something volatile moved ahead of the history, and the
 * whole conversation is being reprocessed at uncached prices every turn.
 */
export const turnUsage = pgTable(
  "turn_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    // `session_messages.seq` of the user message that opened the turn. One row
    // per API call, so a turn with tool rounds in it contributes several rows
    // under the same turnSeq — which is what makes per-turn cost groupable.
    turnSeq: integer("turn_seq").notNull(),
    model: varchar("model", { length: 64 }).notNull(),
    // `input_tokens` reports only the UNCACHED REMAINDER. Total prompt size is
    // the sum of the three token columns, not the first one.
    uncachedTokens: integer("uncached_tokens").notNull(),
    cacheReadTokens: integer("cache_read_tokens").notNull(),
    cacheWriteTokens: integer("cache_write_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    cacheHitRatio: real("cache_hit_ratio").notNull(),
    stopReason: varchar("stop_reason", { length: 32 }),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("turn_usage_session_idx").on(t.sessionId, t.turnSeq)],
);

// --- Creator payouts --------------------------------------------------------

export const payouts = pgTable("payouts", {
  id: uuid("id").primaryKey().defaultRandom(),
  creatorId: uuid("creator_id")
    .notNull()
    .references(() => users.id),
  amount: integer("amount_cents").notNull(),
  currency: varchar("currency", { length: 3 }).notNull().default("usd"),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  stripePayoutId: varchar("stripe_payout_id", { length: 255 }),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type Course = typeof courses.$inferSelect;
export type CourseSnapshotRow = typeof courseSnapshots.$inferSelect;
export type CourseReview = typeof courseReviews.$inferSelect;
export type CourseReviewEvent = typeof courseReviewEvents.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type SessionMessage = typeof sessionMessages.$inferSelect;
export type Progress = typeof progress.$inferSelect;
