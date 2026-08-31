/**
 * The builder entrypoint — a SEPARATE PROCESS, not a route.
 *
 * It runs as its own container with read-write access to `snapshots/` while the
 * web app has read-only. That asymmetry is what makes the snapshot isolation
 * invariant a kernel-enforced property rather than a convention (§8.5, §16.2):
 * even a tutor that is fully prompt-injected into attempting a write has no
 * tool that can write and no permission to try with.
 *
 * Usage:
 *   node dist/builder.js work                  drain build_jobs, forever
 *   node dist/builder.js run <jobId>           run one job and exit
 *   node dist/builder.js publish <file.json>   write a prepared definition
 *   node dist/builder.js list [courseId]       show published snapshots
 *   node dist/builder.js reap                  drop snapshot trees with no course
 */

// Declared BEFORE anything imports the snapshot manager. `writeSnapshot` reads
// this at module evaluation and refuses to run in any other role, so the
// imports below must be dynamic.
process.env.AGENT_TUTOR_ROLE = "builder";

const POLL_MS = Number(process.env.BUILDER_POLL_MS ?? 3_000);

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);

  switch (command) {
    case "work":
      await work();
      break;
    case "run":
      await runOne(args[0]);
      break;
    case "publish":
      await publish(args[0]);
      break;
    case "list":
      await list(args[0]);
      break;
    case "reap": {
      const removed = await reapOrphanSnapshots();
      console.log(
        removed
          ? `reaped ${removed} orphan snapshot tree(s)`
          : "no orphan snapshot trees",
      );
      break;
    }
    default:
      console.log(
        [
          "AgentTutor builder — the only writer of snapshots/",
          "",
          "  work                     drain queued build jobs, forever",
          "  run <jobId>              run a single job and exit",
          "  publish <definition.json>  write an immutable snapshot directly",
          "  list [courseId]          show published snapshots",
          "  reap                     delete snapshot trees no course row points at",
        ].join("\n"),
      );
      process.exitCode = command ? 1 : 0;
  }
}

// --- Queue ------------------------------------------------------------------

async function claimNext(): Promise<string | null> {
  const { db } = await import("../lib/db");
  const { sql } = await import("drizzle-orm");

  // SKIP LOCKED so two builder processes never take the same job.
  const rows = await db.execute<{ id: string }>(sql`
    update build_jobs
       set status = 'running', started_at = now()
     where id = (
       select id from build_jobs
        where status = 'queued'
        order by created_at
        for update skip locked
        limit 1
     )
    returning id
  `);
  return (rows as unknown as { id: string }[])[0]?.id ?? null;
}

/**
 * Remove snapshot trees no course row points at.
 *
 * The builder is the only process allowed to unlink here, so this is where
 * course deletion finishes. Two things produce an orphan: a course deleted from
 * Studio (the rows go, the tree cannot), and a publish that crashed between
 * writing the directory and recording it — the case `publish.ts` already calls
 * "recoverable" and never actually recovered.
 *
 * Keyed on `courses`, not `course_snapshots`: a course that exists but has had
 * a version pruned still owns its tree, and deleting that would be data loss
 * rather than cleanup.
 */
async function reapOrphanSnapshots(): Promise<number> {
  const { db } = await import("../lib/db");
  const { courses } = await import("../lib/db/schema");
  const { courseIdsOnDisk, removeCourseSnapshots } = await import("../lib/course/snapshot");

  const onDisk = await courseIdsOnDisk();
  if (onDisk.length === 0) return 0;

  const known = new Set(
    (await db.select({ id: courses.id }).from(courses)).map((r) => r.id),
  );

  let removed = 0;
  for (const courseId of onDisk) {
    if (known.has(courseId)) continue;
    try {
      if (await removeCourseSnapshots(courseId)) {
        console.log(`builder: reaped orphan snapshot tree ${courseId}`);
        removed++;
      }
    } catch (err) {
      console.error(`builder: could not reap ${courseId}`, err);
    }
  }
  return removed;
}

async function work(): Promise<void> {
  // Once at startup rather than every poll: an orphan is created by a human
  // deleting a course or by a crashed publish, neither of which happens on a
  // three-second cadence, and a readdir of the whole tree per tick is waste.
  const reaped = await reapOrphanSnapshots().catch((err) => {
    console.error("builder: reap failed", err);
    return 0;
  });
  if (reaped) console.log(`builder: reaped ${reaped} orphan snapshot tree(s)`);

  console.log(`builder: draining build_jobs every ${POLL_MS}ms`);
  let stopping = false;
  const stop = () => {
    stopping = true;
    console.log("builder: finishing current job, then exiting");
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  while (!stopping) {
    const id = await claimNext().catch((err) => {
      console.error("builder: claim failed", err);
      return null;
    });
    if (!id) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      continue;
    }
    await execute(id);
  }
}

async function runOne(jobId: string | undefined): Promise<void> {
  if (!jobId) throw new Error("usage: run <jobId>");
  const { db } = await import("../lib/db");
  const { buildJobs } = await import("../lib/db/schema");
  const { eq } = await import("drizzle-orm");
  await db
    .update(buildJobs)
    .set({ status: "running", startedAt: new Date() })
    .where(eq(buildJobs.id, jobId));
  await execute(jobId);
}

async function execute(jobId: string): Promise<void> {
  const { db } = await import("../lib/db");
  const { buildJobs, courses, courseSources } = await import("../lib/db/schema");
  const { eq } = await import("drizzle-orm");
  const { buildCourse, readSources } = await import("../lib/course/builder");
  const { publishSnapshot } = await import("../lib/course/publish");
  const { currentVersion } = await import("../lib/course/snapshot");

  const lines: string[] = [];
  const log = (line: string) => {
    console.log(`  ${line}`);
    lines.push(line);
    // Stream progress into the row so the creator's page can show it while the
    // build is still running.
    void db
      .update(buildJobs)
      .set({ log: lines.join("\n") })
      .where(eq(buildJobs.id, jobId));
  };

  const started = Date.now();
  try {
    const job = await db.query.buildJobs.findFirst({ where: eq(buildJobs.id, jobId) });
    if (!job) throw new Error(`job ${jobId} not found`);

    const course = await db.query.courses.findFirst({
      where: eq(courses.id, job.courseId),
    });
    if (!course) throw new Error(`course ${job.courseId} not found`);

    console.log(`builder: job ${jobId} for "${course.name}"`);
    const entries = await db.query.courseSources.findMany({
      where: eq(courseSources.courseId, job.courseId),
    });
    const sources = await readSources(job.courseId, entries);
    log(`read ${sources.length} of ${entries.length} registered source(s)`);

    const built = await buildCourse({
      sources,
      instructions: job.instructions,
      fallbackSlug: course.slug,
      log,
    });

    const version = nextVersion(await currentVersion(job.courseId));
    log(`publishing v${version}`);

    const result = await publishSnapshot({
      courseId: job.courseId,
      creatorId: course.creatorId,
      version,
      snapshot: built.snapshot,
    });

    log(`done in ${Math.round((Date.now() - started) / 1000)}s`);
    await db
      .update(buildJobs)
      .set({
        status: "succeeded",
        version: result.version,
        finishedAt: new Date(),
        log: lines.join("\n"),
      })
      .where(eq(buildJobs.id, jobId));
    console.log(`builder: job ${jobId} succeeded -> v${result.version}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    lines.push(`FAILED: ${message}`);
    console.error(`builder: job ${jobId} failed —`, message);
    await db
      .update(buildJobs)
      .set({ status: "failed", finishedAt: new Date(), log: lines.join("\n") })
      .where(eq(buildJobs.id, jobId));
  }
}

/** Snapshots are immutable, so every build gets its own version. */
function nextVersion(current: string | null): string {
  if (!current) return "1.0.0";
  const [maj = 1, min = 0] = current.replace(/^v/, "").split(".").map(Number);
  return `${maj}.${min + 1}.0`;
}

// --- Direct publish ---------------------------------------------------------

async function publish(file: string | undefined): Promise<void> {
  if (!file) throw new Error("usage: publish <definition.json>");
  const { readFile } = await import("node:fs/promises");
  const { publishSnapshot } = await import("../lib/course/publish");

  // An operator publishing a definition file by hand is the other legitimate
  // way a course row comes into existence, so this path opts in. The queue
  // path does not, and refuses a job whose course has been deleted.
  const definition = JSON.parse(await readFile(file, "utf8"));
  const result = await publishSnapshot({ ...definition, create: true });
  console.log(
    `published ${definition.courseId} ${result.version} ` +
      `(${result.lessonCount} lessons, ${result.phaseCount} phases)`,
  );
  console.log(`  -> ${result.dir}`);
}

async function list(courseId: string | undefined): Promise<void> {
  const { db } = await import("../lib/db");
  const { courseSnapshots } = await import("../lib/db/schema");
  const { desc, eq } = await import("drizzle-orm");

  const rows = await db.query.courseSnapshots.findMany({
    where: courseId ? eq(courseSnapshots.courseId, courseId) : undefined,
    orderBy: desc(courseSnapshots.createdAt),
    limit: 50,
  });

  for (const row of rows) {
    console.log(
      `${row.courseId}  ${row.version.padEnd(10)} ${String(row.lessonCount).padStart(3)} lessons  ${row.snapshotPath}`,
    );
  }
  if (rows.length === 0) console.log("no snapshots");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
