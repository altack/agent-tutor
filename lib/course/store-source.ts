import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courseSources } from "@/lib/db/schema";

/**
 * The shared tail of every ingestion path.
 *
 * Extracted so the learner's goal flow and Studio register sources exactly the
 * same way. Two implementations of "write the file, record the row" is how the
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
  return path.resolve(/* turbopackIgnore: true */ process.env.UPLOAD_ROOT ?? "./data/uploads");
}

export class DuplicateSource extends Error {
  constructor(public existingTitle: string) {
    super(`already added as "${existingTitle}"`);
    this.name = "DuplicateSource";
  }
}

export async function storeSource(
  course: { id: string },
  input: { title: string; text: string; type: string },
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
