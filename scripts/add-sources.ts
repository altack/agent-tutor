/**
 * Register local files as course sources, without going through a browser.
 *
 * Create's upload path is `ingestFile` -> `storeSource` (app/actions/goal.ts).
 * This calls the same `ingestFile` and `storeSource`, so a source added here is
 * indistinguishable from one a creator dropped on the page: same duplicate
 * detection by content hash, same generated filename under UPLOAD_ROOT, same
 * row shape for the builder to read.
 *
 * It exists because the files worth building from often live on the developer's
 * disk rather than in a browser's reach.
 *
 *   tsx --env-file-if-exists=.env scripts/add-sources.ts <courseId> <file...>
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "../lib/db";
import { courses } from "../lib/db/schema";
import { DuplicateSource, storeSource } from "../lib/course/store-source";
import { IngestError, ingestFile } from "../lib/course/ingest";

async function main(): Promise<void> {
  const [courseId, ...files] = process.argv.slice(2);
  if (!courseId || files.length === 0) {
    console.error("usage: add-sources.ts <courseId> <file...>");
    process.exit(1);
  }

  const course = await db.query.courses.findFirst({ where: eq(courses.id, courseId) });
  if (!course) throw new Error(`no course ${courseId}`);
  console.log(`course: ${course.name} (${course.slug})`);

  for (const file of files) {
    const title = path.basename(file);
    try {
      // Through the same reader as Create's upload: PDFs and pictures included.
      const got = await ingestFile(new File([await fs.readFile(file)], title));
      await storeSource(course, { title, text: got.text, type: got.type, images: got.images });
      console.log(`  + ${title}  ${got.text.length} chars${got.summary ? `, ${got.summary}` : ""}`);
    } catch (err) {
      if (err instanceof DuplicateSource) {
        console.log(`  = ${title}  already added as "${err.existingTitle}"`);
        continue;
      }
      if (err instanceof IngestError) {
        console.log(`  ! ${title}  ${err.message}`);
        continue;
      }
      throw err;
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
