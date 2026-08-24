"use server";

import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { buildJobs, courses, courseSources, users } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { IngestError, ingestFile, ingestUrl } from "@/lib/course/ingest";

/**
 * Creator-side mutations.
 *
 * Note what is absent: anything that writes a snapshot. The app mounts
 * `snapshots/` read-only, so "publish" here means enqueueing a job for the
 * builder process (§16.2). A Server Action that could write course content
 * would dissolve the isolation invariant the whole design rests on.
 */

const UPLOAD_ROOT = path.resolve(process.env.UPLOAD_ROOT ?? "./data/uploads");

export type StudioState = { error: string | null; ok?: string };

const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

// --- Create -----------------------------------------------------------------

const NewCourse = z.object({
  name: z.string().min(3).max(120),
  description: z.string().min(10).max(600),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]),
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

  const base = slugify(parsed.data.name) || "course";
  let slug = base;
  for (let i = 2; await db.query.courses.findFirst({ where: eq(courses.slug, slug) }); i++) {
    slug = `${base}-${i}`;
    if (i > 50) return { error: "Could not find a free URL for that name." };
  }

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
  redirect(`/studio/${course.id}/build`);
}

// --- Sources ----------------------------------------------------------------

const NewSource = z.object({
  courseId: z.uuid(),
  title: z.string().min(1).max(200),
  text: z.string().min(20).max(2_000_000),
});

/** Ownership is a query predicate, never a fetch followed by an `if`. */
async function ownedCourse(courseId: string, userId: string) {
  const course = await db.query.courses.findFirst({
    where: and(eq(courses.id, courseId), eq(courses.creatorId, userId)),
  });
  if (!course) throw new Error("course not found");
  return course;
}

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

  await storeSource(course, {
    title: parsed.data.title,
    text: parsed.data.text,
    type: "text",
  });

  revalidatePath(`/studio/${course.id}/build`);
  return { error: null, ok: `Added “${parsed.data.title}”.` };
}

/** Shared tail of every ingestion path: write the text, register the row. */
async function storeSource(
  course: { id: string },
  input: { title: string; text: string; type: string; uri?: string },
): Promise<void> {
  // One directory per course, filename generated — never derived from a title
  // or a remote URL, both of which are attacker-controlled text.
  const rel = path.join(course.id, `${randomUUID()}.md`);
  const abs = path.join(UPLOAD_ROOT, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, input.text, "utf8");

  await db.insert(courseSources).values({
    courseId: course.id,
    type: input.type,
    // `uri` is the builder's read path, so it must be the local file. The
    // origin is kept in the title, where it cannot be mistaken for a path.
    uri: rel.split(path.sep).join("/"),
    title: input.title.slice(0, 200),
    contentHash: createHash("sha256").update(input.text).digest("hex"),
    lastFetchedAt: new Date(),
  });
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
    revalidatePath(`/studio/${course.id}/build`);
    return {
      error: null,
      ok: `Fetched “${fetched.title}” — ${Math.round(fetched.text.length / 1024)} KB of text.`,
    };
  } catch (err) {
    // IngestError messages are written to be shown to the creator; anything
    // else is not, so it does not get surfaced verbatim.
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

  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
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
      failed.push(`${file.name}: ${err instanceof IngestError ? err.message : "failed"}`);
    }
  }

  revalidatePath(`/studio/${courseId}/build`);
  if (added.length === 0) return { error: failed.join("; ") };
  return {
    error: failed.length ? failed.join("; ") : null,
    ok: `Added ${added.length} file${added.length === 1 ? "" : "s"}.`,
  };
}

export async function removeSource(courseId: string, sourceId: string): Promise<void> {
  const user = await requireUser();
  await ownedCourse(courseId, user.id);

  const [gone] = await db
    .delete(courseSources)
    .where(and(eq(courseSources.id, sourceId), eq(courseSources.courseId, courseId)))
    .returning();

  if (gone) {
    const abs = path.resolve(UPLOAD_ROOT, gone.uri);
    if (abs.startsWith(UPLOAD_ROOT + path.sep)) {
      await fs.rm(abs, { force: true });
    }
  }
  revalidatePath(`/studio/${courseId}/build`);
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

  await db.insert(buildJobs).values({
    courseId,
    requestedBy: user.id,
    instructions,
  });

  revalidatePath(`/studio/${courseId}/build`);
  return { error: null, ok: "Build queued. The builder picks it up within seconds." };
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
    .set({ published, publishedAt: published ? new Date() : null, updatedAt: new Date() })
    .where(eq(courses.id, courseId));
  revalidatePath(`/studio/${courseId}/build`);
  revalidatePath("/courses");
}
