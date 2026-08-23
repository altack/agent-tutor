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
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses, courseSnapshots, courseSources } from "@/lib/db/schema";
import { writeSnapshot } from "./snapshot";
import type { CourseSnapshot, SourceEntry } from "./types";

export interface PublishInput {
  courseId: string;
  creatorId: string;
  version: string;
  snapshot: Omit<CourseSnapshot, "dir" | "version" | "courseId">;
  /** Publish without flipping `courses.currentVersion` — for a preview build. */
  draft?: boolean;
}

export interface PublishResult {
  version: string;
  dir: string;
  lessonCount: number;
  phaseCount: number;
}

export async function publishSnapshot(input: PublishInput): Promise<PublishResult> {
  const { courseId, version, snapshot } = input;
  const meta = snapshot.metadata;

  const written = await writeSnapshot({ courseId, version, snapshot });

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
        estimatedHours: meta.estimatedHours,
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
          estimatedHours: meta.estimatedHours,
          totalLessons: written.lessonCount,
          totalPhases: written.phaseCount,
          updatedAt: new Date(),
          // The pointer flip. In-flight sessions keep the version they pinned.
          ...(input.draft
            ? {}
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
      })
      .onConflictDoNothing();

    for (const source of snapshot.sourceManifest.sources) {
      await upsertSource(tx, courseId, source);
    }
  });

  return {
    version,
    dir: written.dir,
    lessonCount: written.lessonCount,
    phaseCount: written.phaseCount,
  };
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
