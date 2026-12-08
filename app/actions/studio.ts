"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { buildJobs, courses, courseSources, users } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { IngestError, ingestFile, ingestUrl } from "@/lib/course/ingest";
import { freeSlug, ownedCourse } from "@/lib/course/owner";
import {
  DuplicateSource,
  dropCourseUploads,
  dropSource,
  storeSource,
} from "@/lib/course/store-source";

/**
 * Studio mutations.
 *
 * Note what is absent: anything that writes a snapshot. The app mounts
 * `snapshots/` read-only, so "build" here means enqueueing a job for the
 * builder process (§16.2). A Server Action that could write course content
 * would dissolve the isolation invariant the whole design rests on.
 */

export type StudioState = { error: string | null; ok?: string };

const DIFFICULTY = z.enum(["beginner", "intermediate", "advanced"]);

// --- Create -----------------------------------------------------------------

const NewCourse = z.object({
  name: z.string().min(3).max(120),
  description: z.string().min(10).max(600),
  difficulty: DIFFICULTY,
});

export async function createCourse(
  _prev: StudioState,
  form: FormData,
): Promise<StudioState> {
  const user = await requireUser();
  const parsed = NewCourse.safeParse({
    name: form.get("name"),
    description: form.get("description"),
    difficulty: form.get("difficulty"),
  });
  if (!parsed.success) {
    return { error: "Give it a name, a one-line description, and a level." };
  }

  // Creating a course makes you a creator. No separate application step.
  if (user.role === "learner") {
    await db.update(users).set({ role: "creator" }).where(eq(users.id, user.id));
  }

  const slug = await freeSlug(parsed.data.name);
  if (!slug) return { error: "Could not find a free URL for that name." };

  const [course] = await db
    .insert(courses)
    .values({
      slug,
      name: parsed.data.name,
      description: parsed.data.description,
      difficulty: parsed.data.difficulty,
      creatorId: user.id,
      published: false,
    })
    .returning();

  if (!course) return { error: "Could not create the course." };

  // Guided mode continues the wizard against the real course row, which is why
  // switching to Advanced later cannot lose anything: everything answered so
  // far is already persisted.
  const mode = String(form.get("mode") ?? "guided");
  const from = String(form.get("from") ?? "");
  redirect(
    mode === "advanced"
      ? `/studio/${course.id}`
      : `/studio/${course.id}/guide${from ? `?from=${encodeURIComponent(from)}` : ""}`,
  );
}

// --- Metadata ---------------------------------------------------------------

const Meta = z.object({
  courseId: z.uuid(),
  name: z.string().min(3).max(120),
  description: z.string().min(10).max(600),
  difficulty: DIFFICULTY,
  tags: z.string().max(300).optional(),
});

/**
 * Overview edits. Autosaved from the client, so it returns state rather than
 * redirecting, and it never touches anything the builder owns.
 */
export async function saveCourseMeta(
  _prev: StudioState,
  form: FormData,
): Promise<StudioState> {
  const user = await requireUser();
  const parsed = Meta.safeParse({
    courseId: form.get("courseId"),
    name: form.get("name"),
    description: form.get("description"),
    difficulty: form.get("difficulty"),
    tags: form.get("tags"),
  });
  if (!parsed.success) {
    return { error: "A course needs a name of at least 3 characters and a description." };
  }

  const course = await ownedCourse(parsed.data.courseId, user.id);

  const tags = (parsed.data.tags ?? "")
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 10);

  await db
    .update(courses)
    .set({
      name: parsed.data.name,
      description: parsed.data.description,
      difficulty: parsed.data.difficulty,
      tags,
      updatedAt: new Date(),
    })
    .where(eq(courses.id, course.id));

  revalidatePath(`/studio/${course.id}`);
  return { error: null, ok: "Saved" };
}

// --- Sources ----------------------------------------------------------------

const NewSource = z.object({
  courseId: z.uuid(),
  title: z.string().min(1).max(200),
  text: z.string().min(20).max(2_000_000),
});

export async function addSource(
  _prev: StudioState,
  form: FormData,
): Promise<StudioState> {
  const user = await requireUser();
  const parsed = NewSource.safeParse({
    courseId: form.get("courseId"),
    title: form.get("title"),
    text: form.get("text"),
  });
  if (!parsed.success) {
    return { error: "A source needs a title and at least a paragraph of text." };
  }

  const course = await ownedCourse(parsed.data.courseId, user.id);
  try {
    await storeSource(course, {
      title: parsed.data.title,
      text: parsed.data.text,
      type: "text",
    });
  } catch (err) {
    if (err instanceof DuplicateSource) {
      return { error: `That text is ${err.message}.` };
    }
    throw err;
  }

  revalidatePath(`/studio/${course.id}/sources`);
  return { error: null, ok: `Added "${parsed.data.title}".` };
}

const FetchSource = z.object({
  courseId: z.uuid(),
  url: z.string().min(4).max(2_000),
});

export async function addSourceFromUrl(
  _prev: StudioState,
  form: FormData,
): Promise<StudioState> {
  const user = await requireUser();
  const parsed = FetchSource.safeParse({
    courseId: form.get("courseId"),
    url: form.get("url"),
  });
  if (!parsed.success) return { error: "Enter a URL to fetch." };

  const course = await ownedCourse(parsed.data.courseId, user.id);

  try {
    const fetched = await ingestUrl(parsed.data.url);
    await storeSource(course, {
      title: `${fetched.title} (${new URL(fetched.finalUrl).hostname})`,
      text: fetched.text,
      type: "url",
    });
    revalidatePath(`/studio/${course.id}/sources`);
    return {
      error: null,
      ok: `Fetched "${fetched.title}", ${Math.round(fetched.text.length / 1024)} KB of text.`,
    };
  } catch (err) {
    // IngestError messages are written to be shown to the creator; anything
    // else is not, so it does not get surfaced verbatim.
    if (err instanceof DuplicateSource) return { error: `That page is ${err.message}.` };
    if (err instanceof IngestError) return { error: err.message };
    console.error("[ingest] unexpected failure", err);
    return { error: "Could not fetch that URL." };
  }
}

export async function addSourceFromFile(
  _prev: StudioState,
  form: FormData,
): Promise<StudioState> {
  const user = await requireUser();
  const courseId = z.uuid().parse(form.get("courseId"));
  const course = await ownedCourse(courseId, user.id);

  const files = form
    .getAll("files")
    .filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { error: "Choose at least one file." };

  const added: string[] = [];
  const failed: string[] = [];
  for (const file of files) {
    try {
      const ingested = await ingestFile(file);
      await storeSource(course, {
        title: ingested.title,
        text: ingested.text,
        type: "markdown",
      });
      added.push(ingested.title);
    } catch (err) {
      const why =
        err instanceof DuplicateSource
          ? err.message
          : err instanceof IngestError
            ? err.message
            : "could not be read";
      failed.push(`${file.name}: ${why}`);
    }
  }

  revalidatePath(`/studio/${courseId}/sources`);
  if (added.length === 0) return { error: failed.join("; ") };
  return {
    error: failed.length ? failed.join("; ") : null,
    ok: `Added ${added.length} file${added.length === 1 ? "" : "s"}.`,
  };
}

export async function removeSource(courseId: string, sourceId: string): Promise<void> {
  const user = await requireUser();
  await ownedCourse(courseId, user.id);
  await dropSource(courseId, z.uuid().parse(sourceId));
  revalidatePath(`/studio/${courseId}/sources`);
}

const Rename = z.object({
  courseId: z.uuid(),
  sourceId: z.uuid(),
  title: z.string().min(1).max(200),
});

export async function renameSource(
  _prev: StudioState,
  form: FormData,
): Promise<StudioState> {
  const user = await requireUser();
  const parsed = Rename.safeParse({
    courseId: form.get("courseId"),
    sourceId: form.get("sourceId"),
    title: form.get("title"),
  });
  if (!parsed.success) return { error: "Give the source a name." };

  await ownedCourse(parsed.data.courseId, user.id);
  await db
    .update(courseSources)
    .set({ title: parsed.data.title })
    .where(
      and(
        eq(courseSources.id, parsed.data.sourceId),
        eq(courseSources.courseId, parsed.data.courseId),
      ),
    );

  revalidatePath(`/studio/${parsed.data.courseId}/sources`);
  return { error: null, ok: "Renamed" };
}

// --- Build ------------------------------------------------------------------

export async function requestBuild(
  _prev: StudioState,
  form: FormData,
): Promise<StudioState> {
  const user = await requireUser();
  const courseId = z.uuid().parse(form.get("courseId"));
  const instructions = String(form.get("instructions") ?? "").slice(0, 2_000) || null;

  await ownedCourse(courseId, user.id);

  const sources = await db.query.courseSources.findMany({
    where: eq(courseSources.courseId, courseId),
  });
  if (sources.length === 0) {
    return { error: "Add at least one source before building." };
  }

  const inFlight = await db.query.buildJobs.findFirst({
    where: and(eq(buildJobs.courseId, courseId), eq(buildJobs.status, "queued")),
  });
  if (inFlight) return { error: "A build is already queued for this course." };

  await db.insert(buildJobs).values({ courseId, requestedBy: user.id, instructions });

  revalidatePath(`/studio/${courseId}`);
  redirect(`/build/${courseId}`);
}

/** Polled by the build page so progress appears without a manual refresh. */
export async function latestBuild(courseId: string) {
  const user = await requireUser();
  await ownedCourse(courseId, user.id);
  const job = await db.query.buildJobs.findFirst({
    where: eq(buildJobs.courseId, courseId),
    orderBy: desc(buildJobs.createdAt),
  });
  if (!job) return null;
  return {
    id: job.id,
    status: job.status,
    version: job.version,
    log: job.log,
    createdAt: job.createdAt.toISOString(),
  };
}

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
  revalidatePath(`/studio/${courseId}`);
  revalidatePath("/courses");
  revalidatePath(`/courses/${course.slug}`);
}

/**
 * Delete a course outright.
 *
 * There was no delete at all before this, which is why the only way to remove a
 * course was hand-written SQL — and hand-written SQL cleans up nothing on disk.
 *
 * Two halves, deliberately split by who is allowed to write what:
 *
 *   - The rows go here. All nine foreign keys to `courses` are ON DELETE
 *     CASCADE, so one statement takes sessions, messages, progress,
 *     submissions, enrollments, sources, snapshots, jobs and analytics with it.
 *   - The snapshot tree does NOT. The app mounts `snapshots/` read-only, so an
 *     action that unlinked it would be claiming a permission the container does
 *     not have (§16.2). The builder reaps the orphan on its next pass; until
 *     then it is a directory nothing points at, which is exactly the state a
 *     failed publish already leaves behind.
 *
 * Uploads are the app's own, so those go immediately.
 */
export async function deleteCourse(courseId: string): Promise<void> {
  const user = await requireUser();
  const course = await ownedCourse(courseId, user.id);

  await db.delete(courses).where(eq(courses.id, courseId));

  // After the rows, never before: a failure here leaves files without a course,
  // which the reaper handles. The reverse leaves a course without its sources.
  await dropCourseUploads(courseId).catch((err) => {
    console.error(`[studio] could not remove uploads for ${courseId}`, err);
  });

  revalidatePath("/studio");
  revalidatePath("/courses");
  revalidatePath(`/courses/${course.slug}`);
  revalidatePath("/dashboard");
  // No redirect: this is called from a client transition that wraps it in a
  // try/catch, and `redirect` signals by throwing — the catch would report a
  // successful delete as a failure. The caller navigates.
}

// --- Preview ----------------------------------------------------------------

export interface PreviewLesson {
  id: number;
  title: string;
  phaseTitle: string;
  estimatedMinutes: number;
  objectives: string[];
  content: string;
  exercise: { title: string; instructions: string } | null;
  /** Built in advance by the figure pass; served sandboxed by app/api/figure. */
  figures: { id: string; title: string; caption: string; src: string }[];
}

/**
 * A lesson, read for the creator's own preview.
 *
 * Deliberately not `fetchLesson`: that one gates on enrolment, which a creator
 * reviewing an unpublished draft does not have. Ownership is the predicate
 * here instead. `solutionCode` is stripped on both paths for the same reason -
 * anyone with devtools can read a server response.
 */
export async function previewLesson(courseId: string, lessonId: number): Promise<PreviewLesson> {
  const user = await requireUser();
  const course = await ownedCourse(z.uuid().parse(courseId), user.id);
  if (!course.currentVersion) throw new Error("course has not been built");

  const { findLesson, loadSnapshot, readLesson } = await import("@/lib/course/snapshot");
  const snapshot = await loadSnapshot(course.id, course.currentVersion);
  const id = z.int().min(1).max(10_000).parse(lessonId);
  const lesson = await readLesson(snapshot, id);
  const found = findLesson(snapshot, id);

  return {
    id: lesson.id,
    title: lesson.title,
    phaseTitle: found?.phase.title ?? "",
    estimatedMinutes: lesson.estimatedMinutes,
    objectives: lesson.objectives,
    content: lesson.content,
    exercise: lesson.exercise
      ? { title: lesson.exercise.title, instructions: lesson.exercise.instructions }
      : null,
    // The figure route lets the course's creator read any version.
    figures: (lesson.figures ?? []).map((f) => ({
      id: f.id,
      title: f.title,
      caption: f.caption,
      src: `/api/figure/${course.id}/${snapshot.version}/${encodeURIComponent(f.id)}`,
    })),
  };
}
