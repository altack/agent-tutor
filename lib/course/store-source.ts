import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courseSources } from "@/lib/db/schema";
import { imageFileName, type SourceImageFile } from "./source-images";

/**
 * The shared tail of every ingestion path.
 *
 * Extracted so the learner's goal flow and scripts/add-sources.ts register
 * sources exactly the same way. Two implementations of "write the file, record the row" is how the
 * builder ends up with a source it cannot read.
 *
 * Ownership checks deliberately live in `./owner`, which has no filesystem
 * imports, so pages that only need to prove a course belongs to somebody do not
 * pull this module in.
 */

/**
 * Resolved per call rather than at module load. At module scope the bundler
 * sees a dynamic `path.resolve` and traces the entire project into the server
 * output, public folder and all.
 */
function uploadRoot(): string {
  const dir = path.resolve(
    /* turbopackIgnore: true */ process.env.UPLOAD_ROOT ?? "./data/uploads",
  );
  // The default is relative, so it follows `process.cwd()`. A server started
  // inside `.next/standalone` therefore grows its own upload tree there,
  // invisible to git and to every tool that looks at `data/`. See the matching
  // guard on SNAPSHOT_ROOT in ./snapshot.
  if (dir.split(path.sep).includes(".next")) {
    throw new Error(
      `UPLOAD_ROOT resolved inside a build output: ${dir}. ` +
        "Set UPLOAD_ROOT to an absolute path, or start the server from the repo root.",
    );
  }
  return dir;
}

/**
 * Remove one course's uploaded sources.
 *
 * Uploads are the app's to write — unlike snapshots, which only the builder may
 * touch — so deleting a course can clean these up directly.
 */
export async function dropCourseUploads(courseId: string): Promise<void> {
  const root = uploadRoot();
  const dir = path.resolve(root, courseId);
  if (!dir.startsWith(root + path.sep)) return;
  await fs.rm(dir, { recursive: true, force: true });
}

export class DuplicateSource extends Error {
  constructor(public existingTitle: string) {
    super(`already added as "${existingTitle}"`);
    this.name = "DuplicateSource";
  }
}

export async function storeSource(
  course: { id: string },
  input: { title: string; text: string; type: string; images?: SourceImageFile[] },
): Promise<void> {
  const hash = createHash("sha256").update(input.text).digest("hex");

  // Duplicate detection. `contentHash` was already computed and stored and
  // nothing read it; the same document arriving twice under two names is the
  // common case when a creator pastes and then also uploads the file.
  const existing = await db.query.courseSources.findFirst({
    where: and(eq(courseSources.courseId, course.id), eq(courseSources.contentHash, hash)),
  });
  if (existing) throw new DuplicateSource(existing.title ?? existing.uri);

  // One directory per course, filename generated - never derived from a title
  // or a remote URL, both of which are attacker-controlled text.
  const rel = path.join(course.id, `${randomUUID()}.md`);
  const abs = path.join(uploadRoot(), rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, input.text, "utf8");

  // Pictures go beside the text, named by their hash, so two sources that
  // carry the same figure share one file. A file already there is the same
  // bytes by construction, and is left alone.
  if (input.images?.length) {
    const dir = path.join(uploadRoot(), course.id, "images");
    await fs.mkdir(dir, { recursive: true });
    for (const img of input.images) {
      await fs.writeFile(path.join(dir, imageFileName(img.id)), img.bytes, { flag: "wx" }).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== "EEXIST") throw err;
      });
    }
  }

  await db.insert(courseSources).values({
    courseId: course.id,
    type: input.type,
    // `uri` is the builder's read path, so it must be the local file. The
    // origin is kept in the title, where it cannot be mistaken for a path.
    uri: rel.split(path.sep).join("/"),
    title: input.title.slice(0, 200),
    contentHash: hash,
    lastFetchedAt: new Date(),
  });
}

/** Delete the row and the file behind it, refusing to escape the upload root. */
export async function dropSource(courseId: string, sourceId: string): Promise<void> {
  const [gone] = await db
    .delete(courseSources)
    .where(and(eq(courseSources.id, sourceId), eq(courseSources.courseId, courseId)))
    .returning();

  if (!gone) return;
  const root = uploadRoot();
  const abs = path.resolve(root, gone.uri);
  if (abs.startsWith(root + path.sep)) {
    await fs.rm(abs, { force: true });
  }
}
