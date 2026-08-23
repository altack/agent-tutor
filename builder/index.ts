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
 *   node dist/builder.js publish <definition.json>
 *   node dist/builder.js list [courseId]
 */

// Declared BEFORE anything imports the snapshot manager. `writeSnapshot` reads
// this at module evaluation and refuses to run in any other role, so the
// imports below must be dynamic.
process.env.AGENT_TUTOR_ROLE = "builder";

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);

  switch (command) {
    case "publish":
      await publish(args[0]);
      break;
    case "list":
      await list(args[0]);
      break;
    default:
      console.log(
        [
          "AgentTutor builder — the only writer of snapshots/",
          "",
          "  publish <definition.json>   write an immutable snapshot and flip the pointer",
          "  list [courseId]             show published snapshots",
        ].join("\n"),
      );
      process.exitCode = command ? 1 : 0;
  }
}

async function publish(file: string | undefined): Promise<void> {
  if (!file) throw new Error("usage: publish <definition.json>");

  const { readFile } = await import("node:fs/promises");
  const { publishSnapshot } = await import("../lib/course/publish");

  const definition = JSON.parse(await readFile(file, "utf8"));
  const result = await publishSnapshot(definition);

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
