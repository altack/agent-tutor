import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Where repository copies live while a course is built from them.
 *
 * Not under uploads: the builder mounts uploads read-only, and it is the
 * builder that deletes a copy when the build ends. Both processes write here.
 * One folder per build job, `<course>/<job>/`, so a new attempt never meets
 * the leftovers of an old one.
 *
 * A copy is never kept: private code is the creator's, given for one build.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Resolved per call; see `uploadRoot` in ../store-source for why. */
export function checkoutRoot(): string {
  const dir = path.resolve(
    /* turbopackIgnore: true */ process.env.CHECKOUT_ROOT ?? "./data/checkouts",
  );
  if (dir.split(path.sep).includes(".next")) {
    throw new Error(
      `CHECKOUT_ROOT resolved inside a build output: ${dir}. ` +
        "Set CHECKOUT_ROOT to an absolute path, or start the server from the repo root.",
    );
  }
  return dir;
}

/** The folder for one job's copy. Ids are checked: they become a path. */
export function checkoutDir(courseId: string, jobId: string): string {
  if (!UUID.test(courseId) || !UUID.test(jobId)) throw new Error("checkout ids must be UUIDs");
  return path.join(checkoutRoot(), courseId, jobId);
}

/** The repository itself, inside the job's folder. */
export function repoDir(courseId: string, jobId: string): string {
  return path.join(checkoutDir(courseId, jobId), "repo");
}

/** Delete one job's copy, and the course folder once it is empty. */
export async function removeCheckout(courseId: string, jobId: string): Promise<void> {
  const dir = checkoutDir(courseId, jobId);
  await fs.rm(dir, { recursive: true, force: true });
  await fs.rmdir(path.dirname(dir)).catch(() => undefined);
}

/** Every `<course>/<job>` folder on disk. */
export async function checkoutsOnDisk(): Promise<{ courseId: string; jobId: string }[]> {
  const root = checkoutRoot();
  const out: { courseId: string; jobId: string }[] = [];
  const courses = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  for (const c of courses) {
    if (!c.isDirectory() || !UUID.test(c.name)) continue;
    const jobs = await fs.readdir(path.join(root, c.name), { withFileTypes: true }).catch(() => []);
    for (const j of jobs) {
      if (j.isDirectory() && UUID.test(j.name)) out.push({ courseId: c.name, jobId: j.name });
    }
  }
  return out;
}
