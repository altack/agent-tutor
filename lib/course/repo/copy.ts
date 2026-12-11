import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { buildJobs, courseSources } from "@/lib/db/schema";
import { IngestError, publicAddresses } from "../ingest";
import { removeCheckout, repoDir } from "./checkouts";
import { CloneError, cloneRepo, probeRepo, type Probe } from "./git";
import type { RepoAddress } from "./url";

/**
 * The app's half of a repository source.
 *
 * Create answers at once and calls `copyRepository` after its response (Next's
 * `after()`), so the token lives only in that call's memory: not in the
 * database, not in the job, not on disk. The job waits as `fetching`, which
 * the builder never claims; the copy queues it, or fails it with a reason the
 * creator can act on. If the app stops mid-copy, the builder fails the job
 * once it is stale and deletes what was left (builder/index.ts).
 */

export type CopyInput = {
  courseId: string;
  jobId: string;
  sourceId: string;
  repo: RepoAddress;
  branch?: string;
  subPath?: string;
  token?: string;
};

export async function copyRepository(input: CopyInput): Promise<void> {
  const { courseId, jobId, sourceId, repo, branch, subPath } = input;
  try {
    const [pinned] = await publicAddresses(repo.host);
    const got = await cloneRepo(
      { repo, branch, subPath, token: input.token, dest: repoDir(courseId, jobId) },
      pinned ?? null,
    );
    const at = got.branch ?? branch;
    await db
      .update(courseSources)
      .set({
        title: `${repo.name}${at ? ` (${at})` : ""}${subPath ? `, ${subPath}/` : ""}`.slice(0, 255),
        contentHash: got.commit,
        detail: { branch: at ?? undefined, subPath, commit: got.commit },
        lastFetchedAt: new Date(),
      })
      .where(eq(courseSources.id, sourceId));
    const note = `note: repository copied: ${repo.name}${at ? ` at ${at}` : ""}, commit ${got.commit.slice(0, 10)}, ${got.files.toLocaleString("en")} files`;
    const queued = await db
      .update(buildJobs)
      .set({ status: "queued", log: sql`concat_ws(E'\n', ${buildJobs.log}, ${note}::text)` })
      .where(and(eq(buildJobs.id, jobId), eq(buildJobs.status, "fetching")))
      .returning({ id: buildJobs.id });
    // The job was failed as stale or deleted meanwhile: nothing will build
    // from this copy.
    if (!queued.length) await removeCheckout(courseId, jobId);
  } catch (err) {
    await removeCheckout(courseId, jobId).catch(() => undefined);
    const why =
      err instanceof CloneError || err instanceof IngestError ? err.message : "something went wrong on the server";
    if (!(err instanceof CloneError || err instanceof IngestError)) {
      console.error(`repo copy for job ${jobId} failed`, err instanceof Error ? err.message : err);
    }
    const line = `FAILED: Couldn't copy the repository: ${why}.`;
    await db
      .update(buildJobs)
      .set({ status: "failed", finishedAt: new Date(), log: sql`concat_ws(E'\n', ${buildJobs.log}, ${line}::text)` })
      .where(and(eq(buildJobs.id, jobId), eq(buildJobs.status, "fetching")))
      .catch(() => undefined);
  }
}

/** Is a token needed? Asked of the host itself, before the creator gives one. */
export async function checkAccess(repo: RepoAddress): Promise<Probe> {
  try {
    const [pinned] = await publicAddresses(repo.host);
    return await probeRepo(repo, pinned ?? null);
  } catch (err) {
    return { access: "error", why: err instanceof IngestError ? err.message : "the host couldn't be checked" };
  }
}
