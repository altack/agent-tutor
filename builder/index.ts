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
 *   node dist/builder.js migrate               apply lib/db/migrations not yet applied
 *   node dist/builder.js run <jobId> [--sources <dir>]
 *                                              run one job and exit; --sources reads
 *                                              the course's sources from another root
 *   node dist/builder.js publish <file.json>   write a prepared definition
 *   node dist/builder.js list [courseId]       show published snapshots
 *   node dist/builder.js reap                  drop snapshot trees with no course
 *   node dist/builder.js figure <courseId> <lessonId> [concept] [interaction] [--keep]
 *                                              draw one diagram into a new version
 *   node dist/builder.js review <courseId> [lessonIds] [--sources <dir>] [--web]
 *                                              adversarially review a published course;
 *                                              --web lets the author read official pages
 *   node dist/builder.js narrate <courseId> [lessonIds] [--plain] [--force]
 *                                              record lesson voice-overs into a new version
 */

// Declared BEFORE anything imports the snapshot manager. `writeSnapshot` reads
// this at module evaluation and refuses to run in any other role, so the
// imports below must be dynamic.
process.env.AGENT_TUTOR_ROLE = "builder";

// Boxlite allows one runtime per home directory, and the app server's grader
// already holds the default one (~/.boxlite) on a box that runs both. The
// figure pass boots boxes too, so the builder keeps a home of its own unless
// the deployment names one.
process.env.BOXLITE_HOME ??= `${process.env.HOME ?? "/tmp"}/.boxlite-builder`;

const POLL_MS = Number(process.env.BUILDER_POLL_MS ?? 3_000);

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);

  switch (command) {
    case "work":
      await work();
      break;
    case "run":
      await runOne(args);
      break;
    case "publish":
      await publish(args[0]);
      break;
    case "list":
      await list(args[0]);
      break;
    case "figure":
      await figure(args);
      break;
    case "review":
      await review(args);
      break;
    case "narrate":
      await narrate(args);
      break;
    case "migrate":
      await migrateDatabase();
      break;
    case "changes":
      await recordChanges(args[0]);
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
          "  migrate                  apply lib/db/migrations that the database hasn't had yet",
          "  run <jobId>              run a single job and exit",
          "  publish <definition.json>  write an immutable snapshot directly",
          "  list [courseId]          show published snapshots",
          "  reap                     delete snapshot trees no course row points at",
          "  figure <courseId> <lessonId> [concept] [interaction] [--keep]",
          "                           draw one diagram for a lesson and publish it as a new version;",
          "                           it replaces the lesson's figures unless --keep",
          "  review <courseId> [lessonIds] [--sources <dir>] [--web]",
          "                           adversarially review a published course (or lessons 1,4,7);",
          "                           publishes a new version if anything was fixed; --web lets the",
          "                           author read official pages online to fill a gap",
          "  narrate <courseId> [lessonIds] [--plain] [--force]",
          "                           record voice-overs for lessons without a current one (or 1,4,7)",
          "                           and publish them as a new version; --plain reads the prose as",
          "                           written, with no model call; --force records them again",
          "  changes <courseId>       record what changed in each version published without it,",
          "                           so learners on an older version are moved along with a changelog",
        ].join("\n"),
      );
      process.exitCode = command ? 1 : 0;
  }
}

/**
 * Brings the database up to `lib/db/migrations`, with Drizzle's own migrator
 * (a production dependency, unlike drizzle-kit). Migrations already applied
 * are skipped, so it is safe on every start. Compose runs it once, before the
 * app and the builder. Development pushes the schema instead (`pnpm db:push`),
 * so a development database has no migration history to run this against.
 */
async function migrateDatabase(): Promise<void> {
  const path = await import("node:path");
  const { db } = await import("../lib/db");
  const { migrate } = await import("drizzle-orm/postgres-js/migrator");
  await migrate(db, { migrationsFolder: path.resolve("lib/db/migrations") });
  console.log("database is up to date with lib/db/migrations");
}

// --- Queue ------------------------------------------------------------------

async function claimNext(): Promise<string | null> {
  const { db } = await import("../lib/db");
  const { sql } = await import("drizzle-orm");

  // SKIP LOCKED so two builder processes never take the same job, and never
  // one for a course that already has a job running: every job ends in a
  // publish numbered from the newest version, so two at once would collide.
  const rows = await db.execute<{ id: string }>(sql`
    update build_jobs
       set status = 'running', started_at = now()
     where id = (
       select q.id from build_jobs q
        where q.status = 'queued'
          and not exists (
            select 1 from build_jobs r
             where r.course_id = q.course_id and r.status = 'running'
          )
        order by q.created_at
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
 * course deletion finishes. Two things produce an orphan: a course whose rows
 * were deleted (by SQL; the tree cannot go with them), and a publish that crashed between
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

/** A copy the app started this long ago and never finished: the app stopped. */
const STALE_FETCH_MS = 15 * 60_000;

/**
 * Repository copies: fail the jobs whose copy never finished (the token went
 * with the app's memory, so nothing can resume them), then delete every copy
 * no live job needs. The app deletes a copy that fails; this catches the rest.
 */
async function sweepCheckouts(): Promise<void> {
  const { db } = await import("../lib/db");
  const { buildJobs } = await import("../lib/db/schema");
  const { and, eq, inArray, lt, sql } = await import("drizzle-orm");
  const { checkoutsOnDisk, removeCheckout } = await import("../lib/course/repo/checkouts");

  const line = "FAILED: The repository copy didn't finish (the server restarted). Create the course again; a private repository needs its token again.";
  const stale = await db
    .update(buildJobs)
    .set({ status: "failed", finishedAt: new Date(), log: sql`concat_ws(E'\n', ${buildJobs.log}, ${line}::text)` })
    .where(and(eq(buildJobs.status, "fetching"), lt(buildJobs.createdAt, new Date(Date.now() - STALE_FETCH_MS))))
    .returning({ id: buildJobs.id });
  for (const j of stale) console.log(`builder: repository copy for job ${j.id} never finished; failed it`);

  const onDisk = await checkoutsOnDisk();
  if (!onDisk.length) return;
  const live = new Set(
    (
      await db
        .select({ id: buildJobs.id })
        .from(buildJobs)
        .where(
          and(
            inArray(
              buildJobs.id,
              onDisk.map((c) => c.jobId),
            ),
            inArray(buildJobs.status, ["fetching", "queued", "running"]),
          ),
        )
    ).map((r) => r.id),
  );
  for (const c of onDisk) {
    if (live.has(c.jobId)) continue;
    await removeCheckout(c.courseId, c.jobId).catch((err) =>
      console.error(`builder: could not delete the copy for job ${c.jobId}`, err),
    );
    console.log(`builder: deleted the repository copy for job ${c.jobId}`);
  }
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
  // Repository copies, at startup and then once a minute.
  const sweep = () => sweepCheckouts().catch((err) => console.error("builder: checkout sweep failed", err));
  await sweep();
  let swept = Date.now();

  console.log(`builder: draining build_jobs every ${POLL_MS}ms`);
  let stopping = false;
  const stop = () => {
    stopping = true;
    console.log("builder: finishing current job, then exiting");
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  while (!stopping) {
    if (Date.now() - swept > 60_000) {
      swept = Date.now();
      await sweep();
    }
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

async function runOne(argv: string[]): Promise<void> {
  const at = argv.indexOf("--sources");
  const root = at >= 0 ? argv[at + 1] : undefined;
  const [jobId] = at >= 0 ? argv.filter((_, i) => i !== at && i !== at + 1) : argv;
  if (!jobId || (at >= 0 && !root)) throw new Error("usage: run <jobId> [--sources <dir>]");
  const { db } = await import("../lib/db");
  const { buildJobs } = await import("../lib/db/schema");
  const { eq } = await import("drizzle-orm");
  await db
    .update(buildJobs)
    .set({ status: "running", startedAt: new Date() })
    .where(eq(buildJobs.id, jobId));
  await execute(jobId, root);
}

async function execute(jobId: string, sourceRoot?: string): Promise<void> {
  const { db } = await import("../lib/db");
  const { buildJobs, courses, courseSources } = await import("../lib/db/schema");
  const { eq } = await import("drizzle-orm");

  const kind = await db.query.buildJobs
    .findFirst({ where: eq(buildJobs.id, jobId), columns: { kind: true } })
    .then((j) => j?.kind);
  if (kind === "narrate") return executeNarration(jobId);
  const { buildCourse, readSources } = await import("../lib/course/builder");
  const { publishSnapshot } = await import("../lib/course/publish");
  const { currentVersion, loadSnapshot } = await import("../lib/course/snapshot");
  const { openReview, closeReview } = await import("../lib/course/review-store");
  const { REVIEW_MODEL } = await import("../lib/course/course-review");
  const { scopeLabel } = await import("../lib/course/audio-jobs");
  const { CHOSEN_NAME } = await import("../lib/course/goal-check");
  const { isReviewPage } = await import("../lib/course/review-pages");
  const { briefVersion, describeRebuild } = await import("../lib/course/changes-build");
  const { briefLessons } = await import("../lib/course/changes");

  const lines: string[] = [];
  const log = (line: string) => {
    console.log(`  ${line}`);
    lines.push(line);
    // Stream progress into the row so the creator's page can show it while the
    // build is still running.
    // A Drizzle query runs only when awaited or then'd: `void` alone built
    // it and threw it away, so the row stayed empty until the build ended.
    db.update(buildJobs)
      .set({ log: lines.join("\n") })
      .where(eq(buildJobs.id, jobId))
      .catch(() => undefined);
  };

  const started = Date.now();
  // The adversarial review runs inside the build, between writing and
  // figures; its record outlives the build either way. BUILDER_REVIEW=0
  // turns it off.
  let review: Awaited<ReturnType<typeof openReview>> | null = null;
  try {
    const job = await db.query.buildJobs.findFirst({ where: eq(buildJobs.id, jobId) });
    if (!job) throw new Error(`job ${jobId} not found`);
    // The app's notes on the sources (what could not be read) stay on top;
    // anything else is an earlier attempt's progress and starts over.
    lines.push(...(job.log ?? "").split("\n").filter((l) => l.startsWith("note: ")));

    const course = await db.query.courses.findFirst({
      where: eq(courses.id, job.courseId),
    });
    if (!course) throw new Error(`course ${job.courseId} not found`);

    console.log(`builder: job ${jobId} for "${course.name}"`);
    const entries = await db.query.courseSources.findMany({
      where: eq(courseSources.courseId, job.courseId),
    });
    // A repository is read through its copy, not as an uploaded file: the
    // explorer maps it into a checked fact sheet, which the course is written
    // from like any other source (docs/plans/repositories.md).
    const gitSource = entries.find((e) => e.type === "git");
    const explored = gitSource ? await exploreRepository(job, gitSource, course.description, log) : null;
    // Pages an earlier review read are not planned from (readSources skips them).
    const registered = entries.filter((e) => !isReviewPage(e.uri));
    const sources = [...(explored ? [explored.source] : []), ...(await readSources(job.courseId, registered, sourceRoot))];
    log(`read ${sources.length} of ${registered.length} registered source(s)`);

    if (process.env.BUILDER_REVIEW !== "0") {
      review = await openReview({
        courseId: job.courseId,
        buildJobId: jobId,
        reviewerModel: REVIEW_MODEL,
        authorModel: process.env.BUILDER_WRITE_MODEL ?? "claude-opus-5-5",
      });
    }

    // A rebuild keeps the runtime the course was set up with: its grader
    // image and the packages that image bakes.
    const current = await currentVersion(job.courseId);
    const runtime = current
      ? await loadSnapshot(job.courseId, current).then((s) => s.runtime, () => undefined)
      : undefined;

    const built = await buildCourse({
      sources,
      instructions: job.instructions,
      fallbackSlug: course.slug,
      log,
      review,
      runtime,
      repo: explored?.repo,
      web: job.webLookup,
    });

    // A name the creator chose (suggested at Create, kept or changed by them)
    // stays; a stand-in cut from the goal gives way to the plan's name.
    if (job.instructions?.includes(CHOSEN_NAME)) built.snapshot.metadata.name = course.name;

    const version = nextVersion(await currentVersion(job.courseId));

    // Learners part-way through the version they're served move to this one
    // on their next visit: what to tell them, and where their progress goes.
    const served = course.currentVersion;
    const changes = served
      ? await briefVersion(job.courseId, served)
          .then((prev) => describeRebuild(served, prev, briefLessons(built.snapshot.phases), log))
          .catch((err: unknown) => {
            log(`changes: none recorded (${err instanceof Error ? err.message.slice(0, 160) : "failed"})`);
            return null;
          })
      : null;

    log(`publishing v${version}`);
    const result = await publishSnapshot({
      courseId: job.courseId,
      creatorId: course.creatorId,
      version,
      snapshot: built.snapshot,
      changes,
    });

    if (review) {
      await closeReview(
        review,
        built.review
          ? { ...built.review, version: result.version }
          : { status: "failed", summary: null, version: result.version, reason: "the build returned no review outcome" },
      );
      review = null;
    }

    // Audio, if the creator asked for it: one job per chapter, queued behind
    // this one, so the course is usable while the voice catches up.
    if (job.narrate) {
      const at = Date.now();
      await db.insert(buildJobs).values(
        built.snapshot.phases.map((phase, i) => ({
          courseId: job.courseId,
          requestedBy: job.requestedBy,
          kind: "narrate" as const,
          scope: {
            phaseId: phase.id,
            phaseTitle: phase.title,
            lessonIds: phase.lessons.map((l) => l.id),
            label: scopeLabel({ index: i + 1, title: phase.title }),
          },
          // Distinct times, so the queue takes the chapters in order.
          createdAt: new Date(at + i),
        })),
      );
      log(`audio queued for ${built.snapshot.phases.length} chapter(s)`);
    }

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
    if (review) {
      await closeReview(review, { status: "failed", summary: null, version: null, reason: message }).catch((e) =>
        console.error("builder: could not close the review —", e instanceof Error ? e.message : e),
      );
    }
    await db
      .update(buildJobs)
      .set({ status: "failed", finishedAt: new Date(), log: lines.join("\n") })
      .where(eq(buildJobs.id, jobId));
  } finally {
    // A repository copy is for one build, whatever its outcome.
    const { removeCheckout } = await import("../lib/course/repo/checkouts");
    const courseId = await db.query.buildJobs
      .findFirst({ where: eq(buildJobs.id, jobId), columns: { courseId: true } })
      .then((j) => j?.courseId);
    if (courseId) {
      await removeCheckout(courseId, jobId).catch((err) =>
        console.error(`builder: could not delete the copy for job ${jobId}`, err),
      );
    }
  }
}

/**
 * A repository's half of a build: scan the copy, have the explorer map it,
 * keep the checked fact sheet on the job, and hand it back as the source the
 * lessons are written from, with the copy for the review to read.
 */
async function exploreRepository(
  job: { id: string; courseId: string },
  source: { uri: string; title: string | null; detail: { subPath?: string; commit?: string } | null },
  goal: string,
  log: (line: string) => void,
): Promise<{ source: import("../lib/course/builder").BuilderSource; repo: string }> {
  const { db } = await import("../lib/db");
  const { buildJobs } = await import("../lib/db/schema");
  const { eq } = await import("drizzle-orm");
  const { promises: fs } = await import("node:fs");
  const { repoDir } = await import("../lib/course/repo/checkouts");
  const { surveyRepo } = await import("../lib/course/repo/survey");
  const { writeDossier } = await import("../lib/course/repo/explorer");
  const { REPO_MODEL, modelState } = await import("../lib/course/repo/ollama");
  const { factSheetSource } = await import("../lib/course/repo/fact-sheet");

  const repo = repoDir(job.courseId, job.id);
  if (!(await fs.stat(repo).catch(() => null))?.isDirectory()) {
    throw new Error("The copy of the repository is gone. Create the course again.");
  }
  const model = await modelState();
  if (model.state !== "ready") {
    throw new Error(
      model.state === "unreachable"
        ? "The local model isn't running (Ollama can't be reached)."
        : `The local model ${REPO_MODEL} isn't ready yet.`,
    );
  }

  const subPath = source.detail?.subPath;
  const survey = await surveyRepo(repo, subPath);
  log(
    `surveyed ${survey.files} files: ${survey.languages.slice(0, 3).map((l) => l.name).join(", ") || "no code"}; ${survey.docs.length} docs, ${survey.tests.files} tests, ${survey.history.commits.length} commits${survey.hidden ? `; ${survey.hidden} secrets files left out` : ""}`,
  );
  const dossier = await writeDossier(repo, survey, { name: source.title ?? source.uri, commit: source.detail?.commit ?? "", goal }, { log });
  await db.update(buildJobs).set({ dossier }).where(eq(buildJobs.id, job.id));
  log(
    `fact sheet: ${dossier.checked.kept} checked facts, ${dossier.checked.dropped} dropped, ${dossier.questions.length} questions for a maintainer`,
  );
  return { source: factSheetSource(dossier, { uri: source.uri, title: source.title ?? source.uri }), repo };
}

/**
 * Record audio for the lessons a narrate job names, and publish it as a patch
 * of the newest version: same text, now with a voice. Lessons that already
 * have current audio are skipped; a run where none comes out fails the job.
 *
 * Progress goes into the row as structured JSON, about once a second, for the
 * course page and the sidebar to draw (lib/course/audio-jobs.ts).
 */
async function executeNarration(jobId: string): Promise<void> {
  const { db } = await import("../lib/db");
  const { buildJobs, courses } = await import("../lib/db/schema");
  const { eq } = await import("drizzle-orm");
  const { loadDefinition, narrationCurrent } = await import("../lib/course/snapshot");
  const { narrateLessons } = await import("../lib/course/narration");
  const { publishSnapshot } = await import("../lib/course/publish");
  const { applyNarrationEvent, startProgress } = await import("../lib/course/audio-jobs");
  type Progress = import("../lib/course/audio-jobs").NarrationProgress;

  const lines: string[] = [];
  let progress: Progress | null = null;
  let timer: NodeJS.Timeout | null = null;
  const save = () =>
    db
      .update(buildJobs)
      .set({ log: lines.join("\n"), progress })
      .where(eq(buildJobs.id, jobId))
      .catch(() => undefined);
  const soon = () => {
    timer ??= setTimeout(() => {
      timer = null;
      void save();
    }, 1_000);
  };
  const log = (line: string) => {
    console.log(`  ${line}`);
    lines.push(line);
    soon();
  };
  const finish = async (status: "succeeded" | "failed", version: string | null) => {
    if (timer) clearTimeout(timer);
    timer = null;
    await db
      .update(buildJobs)
      .set({ status, version, finishedAt: new Date(), log: lines.join("\n"), progress })
      .where(eq(buildJobs.id, jobId));
  };

  const started = Date.now();
  try {
    const job = await db.query.buildJobs.findFirst({ where: eq(buildJobs.id, jobId) });
    if (!job?.scope) throw new Error(`narrate job ${jobId} has no lessons named`);
    const course = await db.query.courses.findFirst({ where: eq(courses.id, job.courseId) });
    if (!course) throw new Error(`course ${job.courseId} not found`);
    console.log(`builder: audio job ${jobId} for "${course.name}": ${job.scope.label}`);

    const { version: from, snapshot } = await loadDefinition(job.courseId);
    const named = new Set(job.scope.lessonIds);
    const all = snapshot.phases.flatMap((p) => p.lessons).filter((l) => named.has(l.id));
    const lessons = all.filter((l) => !narrationCurrent(l));
    progress = startProgress(all.map((l) => l.id));
    for (const l of all) {
      if (!lessons.includes(l)) progress = applyNarrationEvent(progress, { type: "lesson", lesson: l.id });
    }
    if (lessons.length === 0) {
      progress = { ...progress, step: "done" };
      log(`v${from} already has audio for ${job.scope.label}`);
      await finish("succeeded", null);
      return;
    }
    log(`${job.scope.label}: recording ${lessons.length} lesson(s) of v${from}`);
    await save();

    const narrated = await narrateLessons({
      courseName: snapshot.metadata.name,
      audience: snapshot.metadata.targetAudience ?? "",
      lessons,
      instructions: null,
      plain: job.scope.plain,
      log,
      on: (event) => {
        progress = applyNarrationEvent(progress!, event);
        soon();
      },
    });
    // Anything the run never reached did not get audio.
    for (const l of progress.lessons) {
      if (l.step !== "done" && l.step !== "failed") {
        progress = applyNarrationEvent(progress, { type: "lesson-failed", lesson: l.id, error: "It wasn't recorded." });
      }
    }
    if (narrated === 0) {
      // One reason for every lesson is the job's reason too.
      const reasons = [...new Set(progress.lessons.map((l) => l.error).filter(Boolean))];
      if (!progress.error && reasons.length === 1) progress = { ...progress, error: reasons[0] };
      throw new Error(progress.error ?? "no lesson came out with audio");
    }

    progress = { ...progress, step: "publishing" };
    await save();
    const result = await publishSnapshot({
      courseId: job.courseId,
      creatorId: course.creatorId,
      version: nextPatch(from),
      snapshot: { ...snapshot, createdAt: new Date().toISOString() },
      keepListing: true,
    });
    progress = { ...progress, step: "done" };
    log(`published v${result.version} with audio for ${narrated} lesson(s) in ${Math.round((Date.now() - started) / 60_000)} min`);
    await finish("succeeded", result.version);
    console.log(`builder: audio job ${jobId} succeeded -> v${result.version}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    lines.push(`FAILED: ${message}`);
    console.error(`builder: audio job ${jobId} failed —`, message);
    if (progress && !progress.error) progress = applyNarrationEvent(progress, { type: "failed", error: "The recording stopped." });
    await finish("failed", null).catch((e) => console.error("builder: could not record the failure —", e));
  }
}

/** Snapshots are immutable, so every build gets its own version. */
function nextVersion(current: string | null): string {
  if (!current) return "1.0.0";
  const [maj = 1, min = 0] = current.replace(/^v/, "").split(".").map(Number);
  return `${maj}.${min + 1}.0`;
}

// --- Figures ----------------------------------------------------------------

/**
 * Draw one diagram for one lesson of a published course, and publish the course
 * again with it as a new patch version. Everything else is carried over
 * unchanged from the newest version, so this is how an existing course gains a
 * figure without a rebuild, and how one is redrawn: the new diagram replaces
 * the lesson's figures (`--keep` appends instead). Sessions pinned to the old
 * version keep what they had.
 *
 * Without a concept and an interaction, the lesson's own title and objectives
 * are the brief and the agent decides what to draw.
 */
async function figure(argv: string[]): Promise<void> {
  const keep = argv.includes("--keep");
  const args = argv.filter((a) => a !== "--keep");
  const [courseId, lessonArg, concept, interaction] = args;
  const lessonId = Number(lessonArg);
  if (!courseId || !Number.isInteger(lessonId)) {
    throw new Error("usage: figure <courseId> <lessonId> [concept] [interaction] [--keep]");
  }
  const { db } = await import("../lib/db");
  const { courses } = await import("../lib/db/schema");
  const { eq } = await import("drizzle-orm");
  const { loadDefinition } = await import("../lib/course/snapshot");
  const { buildFigure } = await import("../lib/course/figures");
  const { publishSnapshot } = await import("../lib/course/publish");

  const course = await db.query.courses.findFirst({ where: eq(courses.id, courseId) });
  if (!course) throw new Error(`course ${courseId} not found`);

  const { version: from, snapshot } = await loadDefinition(courseId);
  const lesson = snapshot.phases.flatMap((p) => p.lessons).find((l) => l.id === lessonId);
  if (!lesson) throw new Error(`lesson ${lessonId} is not in ${courseId} v${from}`);

  const log = (line: string) => console.log(`  ${line}`);
  log(`${course.name} v${from}, lesson ${lessonId}: ${lesson.title}`);
  const drawn = await buildFigure({
    courseName: snapshot.metadata.name,
    lesson,
    brief: {
      concept: concept ?? `(your choice: the parts of this lesson's central idea) ${lesson.objectives.join("; ") || lesson.title}`,
      interaction: interaction ?? "(your choice: what the learner clicks or steps through to see the idea work)",
    },
    instructions: null,
    log,
  });
  if (!drawn) {
    process.exitCode = 1;
    console.log("builder: no figure drawn; nothing published");
    return;
  }

  // Ids must stay unique within the version when the old ones are kept.
  const kept = keep ? (lesson.figures ?? []) : [];
  const taken = new Set(kept.map((f) => f.id));
  let id = drawn.id;
  for (let n = 2; taken.has(id); n++) id = `${drawn.id}-${n}`;
  const replaced = (lesson.figures?.length ?? 0) - kept.length;
  lesson.figures = [...kept, { ...drawn, id }];
  if (replaced > 0) log(`replacing ${replaced} earlier figure${replaced === 1 ? "" : "s"} on this lesson`);

  const version = nextPatch(from);
  const result = await publishSnapshot({
    courseId,
    creatorId: course.creatorId,
    version,
    snapshot: { ...snapshot, createdAt: new Date().toISOString() },
  });
  console.log(`builder: published ${courseId} v${result.version} with figure "${drawn.title}" (${id})`);
}

// --- Review -----------------------------------------------------------------

/**
 * Run the adversarial review over a course that is already published: the
 * one builds now run inline, for courses built before they did (or to look
 * again). Lessons the author fixes are published as a new patch version;
 * figures are carried over as they were, drawn from the earlier text.
 *
 * Sources are the course's registered uploads, as a build reads them.
 * `--sources <dir>` reads the lessons' source paths from another root
 * instead: the seed course's live in a sibling checkout (SEED_SOURCE_ROOT).
 */
async function review(argv: string[]): Promise<void> {
  const web = argv.includes("--web");
  const at = argv.indexOf("--sources");
  const root = at >= 0 ? argv[at + 1] : undefined;
  const args = (at >= 0 ? argv.filter((_, i) => i !== at && i !== at + 1) : argv).filter((a) => a !== "--web");
  const [courseId, only] = args;
  if (!courseId || (at >= 0 && !root)) {
    throw new Error("usage: review <courseId> [lessonIds, e.g. 1,4,7] [--sources <dir>] [--web]");
  }
  const picked = only ? new Set(only.split(",").map(Number)) : null;

  const { db } = await import("../lib/db");
  const { courses } = await import("../lib/db/schema");
  const { eq } = await import("drizzle-orm");
  const { loadDefinition } = await import("../lib/course/snapshot");
  const { readSources } = await import("../lib/course/builder");
  const { readSourceImages, withCards } = await import("../lib/course/image-cards");
  const { openWeb, reviewCourse, withReviewPages, REVIEW_MODEL } = await import("../lib/course/course-review");
  const { isReviewPage } = await import("../lib/course/review-pages");
  const { openReview, closeReview } = await import("../lib/course/review-store");
  const { publishSnapshot } = await import("../lib/course/publish");

  const course = await db.query.courses.findFirst({ where: eq(courses.id, courseId) });
  if (!course) throw new Error(`course ${courseId} not found`);
  const { version: from, snapshot } = await loadDefinition(courseId);
  const lessons = snapshot.phases.flatMap((p) => p.lessons).filter((l) => !picked || picked.has(l.id));
  if (lessons.length === 0) throw new Error(`no such lessons in ${courseId} v${from}`);

  const log = (line: string) => console.log(`  ${line}`);
  log(`${course.name} v${from}: reviewing ${lessons.length} lesson(s)`);
  const lookup = web ? openWeb() : undefined;
  const withSources = await Promise.all(
    lessons.map(async (lesson) => {
      const uris = lesson.sources ?? [];
      const files = uris.filter((u) => !isReviewPage(u));
      const sources: import("../lib/course/builder").BuilderSource[] = await readSources(courseId, files.map((uri) => ({ uri, title: null })), root);
      if (sources.length < files.length) log(`lesson ${lesson.id}: found ${sources.length} of ${files.length} source file(s)`);
      // Pages an earlier review read: read again with --web, so the claims
      // resting on them can still be checked; without it they are missing.
      for (const url of uris.filter(isReviewPage)) {
        if (!lookup) {
          log(`lesson ${lesson.id}: page ${url} not read (add --web)`);
          continue;
        }
        const page = await lookup.read(url).catch((err: unknown) => {
          log(`lesson ${lesson.id}: page ${url} could not be read again: ${err instanceof Error ? err.message : String(err)}`);
          return null;
        });
        if (page) sources.push({ uri: url, title: page.title, text: page.text.slice(0, 30_000), addedBy: "review" });
      }
      return { lesson, sources };
    }),
  );
  // The reviewer checks claims about pictures against their cards, as in a
  // build: cached ones cost nothing, a picture never read is read now.
  const unique = [...new Map(withSources.flatMap((w) => w.sources).map((s) => [s.uri, s])).values()];
  const cards = await readSourceImages({ sources: unique, log });
  if (cards.size) {
    for (const w of withSources) w.sources = w.sources.map((s) => ({ ...s, text: withCards(s.text, cards) }));
  }

  const seen = (l: (typeof lessons)[number]) => JSON.stringify([l.content, l.exercise ?? null, l.objectives, l.sources ?? []]);
  const before = new Map(lessons.map((l) => [l.id, seen(l)]));
  const trail = await openReview({
    courseId,
    buildJobId: null,
    reviewerModel: REVIEW_MODEL,
    authorModel: process.env.BUILDER_WRITE_MODEL ?? "claude-opus-5-5",
  });
  try {
    const outcome = await reviewCourse({
      courseName: snapshot.metadata.name,
      audience: snapshot.metadata.targetAudience ?? "",
      lessons: withSources,
      instructions: null,
      log: trail,
      buildLog: log,
      web: lookup,
    });

    const changed = lessons.filter((l) => before.get(l.id) !== seen(l));
    withReviewPages(snapshot.sourceManifest, outcome.pages);
    let version = from;
    if (changed.length) {
      version = nextPatch(from);
      const published = await publishSnapshot({
        courseId,
        creatorId: course.creatorId,
        version,
        snapshot: { ...snapshot, createdAt: new Date().toISOString() },
        // A fix is not a decision to list the course: a draft stays a draft.
        keepListing: true,
      });
      log(`published v${version} with ${changed.length} revised lesson(s)${changed.some((l) => l.figures?.length) ? "; their figures were drawn from the earlier text" : ""}`);
      if (published.narrationDropped.length) {
        log(`narration dropped for revised lesson(s) ${published.narrationDropped.join(", ")}: run builder narrate ${courseId} ${published.narrationDropped.join(",")}`);
      }
    }
    await closeReview(trail, { ...outcome, version });
    console.log(`builder: review ${trail.reviewId} ${outcome.status} (${trail.count} entries)`);
  } catch (err) {
    await closeReview(trail, { status: "failed", summary: null, version: null, reason: err instanceof Error ? err.message : String(err) }).catch(() => {});
    throw err;
  }
}

// --- Narration --------------------------------------------------------------

/**
 * Record voice-overs for a published course and publish it again as a new
 * patch version, everything else carried over. By default only lessons
 * without a narration that matches their current text; name lessons to pick
 * them, and `--force` to record ones that already have it again.
 *
 * Scripts come from the model unless `--plain`, which reads each lesson's own
 * prose and costs nothing: fine to try the voice, thin on code-heavy lessons.
 */
async function narrate(argv: string[]): Promise<void> {
  const plain = argv.includes("--plain");
  const force = argv.includes("--force");
  const [courseId, only] = argv.filter((a) => !a.startsWith("--"));
  if (!courseId) throw new Error("usage: narrate <courseId> [lessonIds, e.g. 1,4,7] [--plain] [--force]");
  const picked = only ? new Set(only.split(",").map(Number)) : null;

  const { db } = await import("../lib/db");
  const { courses } = await import("../lib/db/schema");
  const { eq } = await import("drizzle-orm");
  const { loadDefinition, narrationCurrent } = await import("../lib/course/snapshot");
  const { narrateLessons, narrationAvailable } = await import("../lib/course/narration");
  const { publishSnapshot } = await import("../lib/course/publish");

  const unavailable = await narrationAvailable();
  if (unavailable) throw new Error(`narration cannot run here: ${unavailable}`);
  const course = await db.query.courses.findFirst({ where: eq(courses.id, courseId) });
  if (!course) throw new Error(`course ${courseId} not found`);
  const { version: from, snapshot } = await loadDefinition(courseId);
  const all = snapshot.phases.flatMap((p) => p.lessons);
  const lessons = all.filter((l) => (picked ? picked.has(l.id) : true) && (force || !narrationCurrent(l)));
  if (lessons.length === 0) {
    console.log(`builder: every ${picked ? "named " : ""}lesson of ${courseId} v${from} already has a current narration (--force to record again)`);
    return;
  }

  const log = (line: string) => console.log(`  ${line}`);
  log(`${course.name} v${from}: narrating ${lessons.length} lesson(s)`);
  const started = Date.now();
  const narrated = await narrateLessons({
    courseName: snapshot.metadata.name,
    audience: snapshot.metadata.targetAudience ?? "",
    lessons,
    instructions: null,
    plain,
    log,
  });
  if (narrated === 0) {
    process.exitCode = 1;
    console.log("builder: no narration recorded; nothing published");
    return;
  }
  const version = nextPatch(from);
  const result = await publishSnapshot({
    courseId,
    creatorId: course.creatorId,
    version,
    snapshot: { ...snapshot, createdAt: new Date().toISOString() },
    keepListing: true,
  });
  console.log(
    `builder: published ${courseId} v${result.version} with ${narrated} narrated lesson(s) ` +
      `in ${Math.round((Date.now() - started) / 60_000)} min`,
  );
}

/** A change that adds to a version without rebuilding it. */
function nextPatch(current: string): string {
  const [maj = 1, min = 0, patch = 0] = current.replace(/^v/, "").split(".").map(Number);
  return `${maj}.${min}.${patch + 1}`;
}

// --- Changes ----------------------------------------------------------------

/**
 * Record changes for the versions of a course that were published without
 * them, each against the version before it: a new minor or major version as a
 * rebuild (lessons mapped by the model), a patch as an update. Versions that
 * have changes are left alone.
 */
async function recordChanges(courseId: string | undefined): Promise<void> {
  if (!courseId) throw new Error("usage: changes <courseId>");
  const { db } = await import("../lib/db");
  const { courseSnapshots } = await import("../lib/db/schema");
  const { and, eq } = await import("drizzle-orm");
  const { briefVersion, describeRebuild, describeUpdate } = await import("../lib/course/changes-build");

  const rows = await db.query.courseSnapshots.findMany({ where: eq(courseSnapshots.courseId, courseId) });
  const part = (v: string) => v.replace(/^v/, "").split(".").map(Number);
  const order = (a: string, b: string) => {
    const [x, y] = [part(a), part(b)];
    for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
    return 0;
  };
  const versions = rows.map((r) => r.version).sort(order);
  for (let i = 1; i < versions.length; i++) {
    const [from, to] = [versions[i - 1]!, versions[i]!];
    if (rows.find((r) => r.version === to)?.changes) continue;
    const [prev, next] = await Promise.all([briefVersion(courseId, from), briefVersion(courseId, to)]);
    const rebuild = part(to)[0] !== part(from)[0] || part(to)[1] !== part(from)[1];
    const changes = rebuild
      ? await describeRebuild(from, prev, next, (line) => console.log(`  ${line}`))
      : await describeUpdate(from, prev, next);
    await db
      .update(courseSnapshots)
      .set({ changes })
      .where(and(eq(courseSnapshots.courseId, courseId), eq(courseSnapshots.version, to)));
    console.log(
      `v${to} from v${from} (${changes.kind}): ${changes.added.length} new, ${changes.removed.length} removed, ` +
        `${changes.changed.length} changed`,
    );
  }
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
