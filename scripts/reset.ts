/**
 * Wipe everything and seed it back. Development only.
 *
 * Written because "delete the course" had no answer that stuck. Rows cascade
 * correctly, but three things outlive them: the snapshot tree, the upload tree,
 * and `.next/standalone` — a complete second copy of the app, with its own
 * `.env` and its own `data/snapshots`, which serves whatever it finds there
 * against whatever database its stale `.env` names. A course deleted from the
 * database on port 5433 was still being served from a build output pointed at
 * 5432, and `.next/` is gitignored so nothing about it showed in a diff.
 *
 * Usage:
 *   pnpm db:reset --yes
 *   pnpm db:reset --yes --force-port     talk to a cluster other than 5433
 *
 * Order matters: schema first (the database is the source of truth for what
 * exists), then the trees it pointed at, then the build output, then seed.
 */
process.env.AGENT_TUTOR_ROLE = "builder";

import { spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The cluster the whole project is documented to use. */
const EXPECTED_PORT = "5433";

interface Options {
  yes: boolean;
  forcePort: boolean;
}

function parseArgs(argv: string[]): Options {
  return {
    yes: argv.includes("--yes") || argv.includes("-y"),
    forcePort: argv.includes("--force-port"),
  };
}

/**
 * Both clusters are usually up on a dev box — the distribution's on 5432 and
 * the project's user-owned one on 5433 — and they hold different data under the
 * same database name. Deleting from the wrong one looks exactly like a delete
 * that did not stick, which is half of why this script exists.
 */
function describeTarget(url: string): { label: string; port: string } {
  const parsed = new URL(url);
  const port = parsed.port || "5432";
  return { label: `${parsed.hostname}:${port}${parsed.pathname}`, port };
}

function run(command: string, args: string[]): void {
  const result = spawnSync(command, args, {
    cwd: REPO_ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} exited ${result.status}`);
  }
}

/** Empty a bind-mount directory without removing the mount point or its .gitkeep. */
async function emptyTree(root: string, label: string): Promise<number> {
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    console.log(`  ${label}: ${root} does not exist, nothing to clear`);
    return 0;
  }

  const { chmodTreeWritable } = await import("../lib/course/snapshot");

  let removed = 0;
  for (const entry of entries) {
    if (entry.name === ".gitkeep") continue;
    const full = path.join(root, entry.name);
    // Snapshots are written 0o444 inside 0o555, so rm fails without this.
    if (entry.isDirectory()) await chmodTreeWritable(full).catch(() => {});
    await fs.rm(full, { recursive: true, force: true });
    removed++;
  }
  console.log(`  ${label}: removed ${removed} entr${removed === 1 ? "y" : "ies"}`);
  return removed;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));

  if (process.env.NODE_ENV === "production") {
    throw new Error("refusing to run with NODE_ENV=production");
  }

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");

  const { label, port } = describeTarget(url);

  console.log("This will DESTROY:");
  console.log(`  · every table in ${label}`);
  console.log(`  · every snapshot and upload under ${REPO_ROOT}/data`);
  console.log(`  · ${path.join(REPO_ROOT, ".next")}`);
  console.log("");

  if (port !== EXPECTED_PORT && !opts.forcePort) {
    throw new Error(
      `DATABASE_URL points at port ${port}, not ${EXPECTED_PORT}.\n` +
        "This project's Postgres is the user-owned cluster on 5433; the " +
        "distribution's cluster on 5432 holds different data under the same " +
        "name. Pass --force-port if you really mean this one.",
    );
  }

  if (!opts.yes) {
    console.log("Nothing done. Re-run with --yes to go ahead.");
    return;
  }

  // 1. Schema. Dropping and recreating takes the drizzle bookkeeping with it,
  //    which `delete from courses` would leave behind pointing at nothing.
  console.log("dropping schema…");
  const { db } = await import("../lib/db");
  const { sql } = await import("drizzle-orm");
  // Two calls, not one string: postgres.js sends a query through the extended
  // protocol, which takes exactly one statement.
  await db.execute(sql.raw("drop schema public cascade"));
  await db.execute(sql.raw("create schema public"));
  console.log("  schema public recreated");

  console.log("applying lib/db/schema.ts…");
  run("pnpm", ["exec", "drizzle-kit", "push", "--force"]);

  // 2. The trees the rows pointed at.
  console.log("clearing data trees…");
  const { SNAPSHOT_ROOT } = await import("../lib/course/snapshot");
  await emptyTree(SNAPSHOT_ROOT, "snapshots");
  await emptyTree(
    path.resolve(process.env.UPLOAD_ROOT ?? path.join(REPO_ROOT, "data/uploads")),
    "uploads",
  );
  const { checkoutRoot } = await import("../lib/course/repo/checkouts");
  await emptyTree(checkoutRoot(), "repository copies");

  // 3. The build output. This is the one that resurrects courses: it carries a
  //    stale .env and a private data/snapshots that no other tool looks at.
  const nextDir = path.join(REPO_ROOT, ".next");
  await fs.rm(nextDir, { recursive: true, force: true });
  console.log(`  removed ${nextDir}`);

  // 4. Seed. The courses first, because seed:db enrols the demo learner in
  //    whatever is published and has nothing to enrol them in otherwise.
  //    `seed/` (saved by `pnpm seed:save`) wins; without it, the hand-built
  //    course from SEED_SOURCE_ROOT.
  console.log("seeding…");
  const sourceRoot = process.env.SEED_SOURCE_ROOT;
  let seededCourse = false;
  const { restoreSeed } = await import("./seed-restore");
  const restored = await restoreSeed({
    seed: path.join(REPO_ROOT, "seed"),
    databaseUrl: process.env.DATABASE_URL!,
    snapshotRoot: SNAPSHOT_ROOT,
    uploadRoot: path.resolve(process.env.UPLOAD_ROOT ?? path.join(REPO_ROOT, "data/uploads")),
  });
  if (restored) {
    console.log("  restored seed/ (rows, snapshots, uploads)");
    seededCourse = true;
  } else if (sourceRoot) {
    try {
      await fs.access(sourceRoot);
      run("pnpm", [
        "exec",
        "tsx",
        "--env-file-if-exists=.env",
        "scripts/seed-course.ts",
      ]);
      seededCourse = true;
    } catch {
      console.log(`  SEED_SOURCE_ROOT=${sourceRoot} is not readable — skipping the course`);
    }
  } else {
    console.log("  SEED_SOURCE_ROOT is not set — skipping the hand-built course");
  }

  run("pnpm", ["exec", "tsx", "--env-file-if-exists=.env", "scripts/seed-db.ts"]);

  console.log("");
  console.log(`done. ${label} is empty apart from${seededCourse ? "" : " users and"} the seed.`);
  console.log("");
  console.log("If you also work in the other checkout of this repo, clear its");
  console.log("build output and data trees too — they share this database but");
  console.log("have their own directories:");
  console.log("  rm -rf .next data/snapshots/* data/uploads/*");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
