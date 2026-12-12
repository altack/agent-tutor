/**
 * Publishing: write an immutable snapshot directory, then flip the pointer.
 *
 * Order matters and is not negotiable. The directory lands first and is only
 * then recorded; a crash between the two leaves an orphan directory nothing
 * references, which is recoverable. The reverse leaves a pointer to content
 * that does not exist, which a learner discovers mid-session.
 *
 * Reachable only from the builder process — `writeSnapshot` refuses otherwise,
 * and in production the app container has no write access to the tree at all.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses, courseSnapshots, courseSources } from "@/lib/db/schema";
import { chmodTreeWritable, writeSnapshot } from "./snapshot";
import { briefLessons, type VersionChanges } from "./changes";
import { briefVersion, describeUpdate } from "./changes-build";
import type { CourseSnapshot, SourceEntry } from "./types";

export interface PublishInput {
  courseId: string;
  creatorId: string;
  version: string;
  snapshot: Omit<CourseSnapshot, "dir" | "version" | "courseId">;
  /** Publish without flipping `courses.currentVersion` — for a preview build. */
  draft?: boolean;
  /**
   * Flip `courses.currentVersion` but leave the listing as it is: a patch that
   * only adds audio must not put a draft course into Explore.
   */
  keepListing?: boolean;
  /**
   * Create the `courses` row when it does not exist.
   *
   * OFF by default, and that default is the point. The insert below is an
   * upsert on `courses.id`, so without this check a publish for a deleted
   * course silently recreates it — published, in the marketplace, enrollable.
   * That is how deleted courses came back: any builder job or seed run holding
   * a stale id resurrected it, and nothing in the delete path could have
   * prevented that.
   *
   * The two callers that legitimately create a course from nothing — the seed
   * script and `builder publish <definition.json>` — say so explicitly.
   */
  create?: boolean;
  /**
   * What changed since the version learners were served, for those part-way
   * through it (./changes). A rebuild passes its own, mapped by a model; left
   * out, the lessons are matched by title, which is right for an update.
   */
  changes?: VersionChanges | null;
}

export interface PublishResult {
  version: string;
  dir: string;
  lessonCount: number;
  phaseCount: number;
  /** Lessons whose narration was left out: their body changed after it was recorded. */
  narrationDropped: number[];
}

export class PublishError extends Error {}

export async function publishSnapshot(input: PublishInput): Promise<PublishResult> {
  const { courseId, version, snapshot } = input;

  // Before anything is written. A publish for a course that no longer exists
  // is either a stale job or a resurrection, and neither should leave a
  // directory behind for `currentVersion` to find.
  const existing = await db.query.courses.findFirst({
    where: eq(courses.id, courseId),
  });
  if (!input.create && !existing) {
    throw new PublishError(
      `course ${courseId} does not exist — refusing to publish. ` +
        "Pass create: true to publish a course that has no row yet.",
    );
  }

  // Measured from what learners are served now. A draft is not served, so it
  // records none; nor does a first version, which has nothing to differ from.
  let changes = input.changes ?? null;
  const served = existing?.currentVersion;
  if (input.changes === undefined && !input.draft && served && served !== version) {
    changes = await briefVersion(courseId, served)
      .then((prev) => describeUpdate(served, prev, briefLessons(snapshot.phases)))
      .catch((err: unknown) => {
        console.error(`[publish] no changes recorded against v${served}`, err);
        return null;
      });
  }

  const written = await writeSnapshot({ courseId, version, snapshot });

  try {
    await recordSnapshot({ ...input, changes }, written);
  } catch (err) {
    // The directory landed but nothing references it. Left in place it would
    // be picked up by `currentVersion()` — a half-published course served to
    // learners — and it would also block a retry at the same version, since
    // snapshots refuse to overwrite. Roll it back.
    await discardSnapshot(written.dir);
    throw err;
  }

  return {
    version,
    dir: written.dir,
    lessonCount: written.lessonCount,
    phaseCount: written.phaseCount,
    narrationDropped: written.narrationDropped,
  };
}

async function recordSnapshot(
  input: PublishInput,
  written: Awaited<ReturnType<typeof writeSnapshot>>,
): Promise<void> {
  const { courseId, version, snapshot } = input;
  const meta = snapshot.metadata;

  await db.transaction(async (tx) => {
    await tx
      .insert(courses)
      .values({
        id: courseId,
        slug: meta.slug,
        name: meta.name,
        description: meta.description,
        creatorId: input.creatorId,
        difficulty: meta.difficulty,
        language: meta.language,
        tags: meta.tags,
        estimatedHours: Math.round(meta.estimatedHours),
        totalLessons: written.lessonCount,
        totalPhases: written.phaseCount,
        currentVersion: input.draft ? undefined : version,
        published: !input.draft,
        publishedAt: input.draft ? undefined : new Date(),
      })
      .onConflictDoUpdate({
        target: courses.id,
        set: {
          name: meta.name,
          description: meta.description,
          difficulty: meta.difficulty,
          tags: meta.tags,
          estimatedHours: Math.round(meta.estimatedHours),
          totalLessons: written.lessonCount,
          totalPhases: written.phaseCount,
          updatedAt: new Date(),
          // The pointer flip. In-flight sessions keep the version they pinned.
          ...(input.draft
            ? {}
            : input.keepListing
              ? { currentVersion: version }
              : { currentVersion: version, published: true, publishedAt: new Date() }),
        },
      });

    await tx
      .insert(courseSnapshots)
      .values({
        courseId,
        version,
        snapshotPath: written.dir,
        manifestDigest: written.manifestDigest,
        lessonCount: written.lessonCount,
        phaseCount: written.phaseCount,
        sourceManifest: snapshot.sourceManifest,
        changes: input.changes ?? null,
      })
      .onConflictDoNothing();

    for (const source of snapshot.sourceManifest.sources) {
      await upsertSource(tx, courseId, source);
    }
  });
}

/** Snapshots are written read-only, so the bits have to come back off to remove one. */
async function discardSnapshot(dir: string): Promise<void> {
  try {
    await chmodTreeWritable(dir);
    await fs.rm(dir, { recursive: true, force: true });
  } catch (err) {
    console.error(`[publish] could not roll back ${dir}`, err);
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function upsertSource(
  tx: Tx,
  courseId: string,
  source: SourceEntry,
): Promise<void> {
  const existing = await tx.query.courseSources.findFirst({
    where: and(
      eq(courseSources.courseId, courseId),
      eq(courseSources.uri, source.uri),
    ),
  });

  if (existing) {
    await tx
      .update(courseSources)
      .set({ contentHash: source.hash, lastFetchedAt: new Date() })
      .where(eq(courseSources.id, existing.id));
    return;
  }

  await tx.insert(courseSources).values({
    courseId,
    type: source.type,
    uri: source.uri,
    title: source.title,
    contentHash: source.hash,
    lastFetchedAt: new Date(),
  });
}
