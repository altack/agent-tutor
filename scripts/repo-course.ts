/**
 * Make a course from a local git checkout, as Create does from an address,
 * and queue its build. Development only: it skips the address, the token and
 * the network, so a repository can be built without hosting it anywhere.
 *
 *   pnpm exec tsx --env-file-if-exists=.env scripts/repo-course.ts <git checkout> --goal "<the course goal>" [--sub <folder>]
 *   pnpm exec tsx --env-file-if-exists=.env scripts/repo-course.ts <git checkout> --course <courseId>
 *
 * With --course, it queues a rebuild of a course it made before, from a fresh
 * copy, with the course's own goal.
 *
 * Then build it with the builder (`pnpm builder run <jobId>`, printed at the
 * end), or let a running `pnpm builder:work` pick it up. BUILDER_MAX_LESSONS=1
 * builds only the plan's first lesson.
 */
import { execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "../lib/db";
import { buildJobs, courses, courseSources, users } from "../lib/db/schema";
import { repoDir } from "../lib/course/repo/checkouts";

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flag = (name: string) => {
    const at = argv.indexOf(name);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  const again = flag("--course");
  const checkout = argv.find((a, i) => !a.startsWith("--") && !["--goal", "--sub", "--course"].includes(argv[i - 1] ?? ""));
  if (!checkout || !(again || flag("--goal")?.trim())) {
    throw new Error('usage: repo-course.ts <git checkout> (--goal "<the course goal>" [--sub <folder>] | --course <courseId>)');
  }
  const src = path.resolve(checkout);
  const name = path.basename(src);

  let course: typeof courses.$inferSelect | undefined;
  let source: { id: string; detail: { subPath?: string } | null } | undefined;
  if (again) {
    course = await db.query.courses.findFirst({ where: eq(courses.id, again) });
    const sources = course ? await db.query.courseSources.findMany({ where: eq(courseSources.courseId, course.id) }) : [];
    source = sources.find((x) => x.type === "git") as typeof source;
    if (!course || !source) throw new Error(`no repository course ${again}`);
  } else {
    const user = (await db.query.users.findFirst({ where: eq(users.email, "learner@agenttutor.local") })) ?? (await db.query.users.findFirst());
    if (!user) throw new Error("no user to own the course: run pnpm seed:db first");
    if (user.role === "learner") await db.update(users).set({ role: "creator" }).where(eq(users.id, user.id));
    const goal = flag("--goal")!.trim();
    const subPath = flag("--sub");
    [course] = await db
      .insert(courses)
      .values({
        slug: `${name}-${Date.now().toString(36)}`.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
        name: goal.slice(0, 120),
        description: goal.slice(0, 600),
        difficulty: "intermediate",
        creatorId: user.id,
        published: false,
      })
      .returning();
    [source] = await db
      .insert(courseSources)
      .values({ courseId: course!.id, type: "git", uri: `file://${src}`, title: `${name}${subPath ? `, ${subPath}/` : ""}`, detail: { subPath } })
      .returning({ id: courseSources.id, detail: courseSources.detail });
  }
  const goal = course!.description;
  const subPath = source!.detail?.subPath;
  const [job] = await db
    .insert(buildJobs)
    .values({
      courseId: course!.id,
      requestedBy: course!.creatorId,
      status: "fetching",
      instructions: [
        `The learner asked for this: "${goal}"`,
        "Shape the curriculum around that goal. Use only the supplied sources for content.",
      ].join("\n"),
    })
    .returning({ id: buildJobs.id });

  // The copy, as Create's clone leaves it: shallow, in the job's folder.
  const dest = repoDir(course!.id, job!.id);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  execFileSync("git", ["clone", "--quiet", "--depth", "50", `file://${src}`, dest], { stdio: "inherit" });
  const commit = execFileSync("git", ["-C", dest, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  await db.update(courseSources).set({ contentHash: commit, detail: { subPath, commit }, lastFetchedAt: new Date() }).where(eq(courseSources.id, source!.id));
  await db
    .update(buildJobs)
    .set({ status: "queued", log: `note: repository copied: ${name}, commit ${commit.slice(0, 10)}` })
    .where(eq(buildJobs.id, job!.id));

  console.log(`course ${course!.id} (${course!.slug}), commit ${commit.slice(0, 10)}`);
  console.log(`build it: pnpm builder run ${job!.id}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
