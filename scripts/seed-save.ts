/**
 * Save the development database as the seed: `seed/`, which `pnpm db:reset`
 * restores. Development only.
 *
 *   seed/db.sql      the rows, as INSERTs (pg_dump, data only)
 *   seed/snapshots/  every published version the rows name
 *   seed/uploads/    the courses' source files, and the pictures they use
 *
 * Left out, on purpose:
 *   - auth_sessions: live sign-in tokens. A copy of one is a way in.
 *   - learner activity: sessions, their messages, progress, enrolments,
 *     exercise submissions, finished checks, analytics and token usage. A seed is
 *     where a learner starts, and a chat transcript is someone's own.
 * Users are kept: the seed accounts use the dev password the README gives,
 * and this script refuses to save an account with any other.
 *
 * Usage:  pnpm seed:save
 */
import { spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SEED = path.join(REPO_ROOT, "seed");
const DEV_PASSWORD = "agenttutor-dev";

const ACTIVITY = [
  "auth_sessions",
  "sessions",
  "session_messages",
  "progress",
  "enrollments",
  "exercise_submissions",
  "lesson_checks",
  "analytics_events",
  "turn_usage",
];

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");

  const { db } = await import("../lib/db");
  const { verifyPassword } = await import("../lib/auth");
  const { SNAPSHOT_ROOT, chmodTreeWritable } = await import("../lib/course/snapshot");
  const { imageRefs, imageFileName } = await import("../lib/course/source-images");

  for (const u of await db.query.users.findMany()) {
    if (u.passwordHash && !(await verifyPassword(DEV_PASSWORD, u.passwordHash))) {
      throw new Error(`${u.email} has a password other than the dev one; not saving it into the repository`);
    }
  }

  await fs.rm(SEED, { recursive: true, force: true });
  await fs.mkdir(SEED, { recursive: true });

  // 1. Rows. INSERTs rather than COPY, so the restore can run them through
  //    postgres.js without psql. pg_dump's `\restrict` lines are psql-only,
  //    and its empty search_path would outlast the restore on a pooled
  //    connection; the INSERTs name their schema, so neither is needed.
  const dump = spawnSync(
    "pg_dump",
    [
      url,
      "--data-only",
      "--schema=public",
      // Named columns: a database migrated column by column keeps its
      // columns in the order they were added, a fresh one in schema order.
      "--column-inserts",
      "--rows-per-insert=100",
      "--no-owner",
      "--no-privileges",
      ...ACTIVITY.map((t) => `--exclude-table-data=public.${t}`),
    ],
    { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 },
  );
  if (dump.status !== 0) throw new Error(`pg_dump failed: ${dump.stderr}`);
  const sql = dump.stdout
    .split("\n")
    .filter((l) => !/^\\(un)?restrict\b/.test(l) && !l.startsWith("SELECT pg_catalog.set_config('search_path'"))
    .join("\n");
  await fs.writeFile(path.join(SEED, "db.sql"), sql, "utf8");
  console.log(`rows: seed/db.sql (${Math.round(sql.length / 1024)} KB)`);

  // 2. Every version the rows name.
  const versions = await db.query.courseSnapshots.findMany({ columns: { courseId: true, version: true } });
  for (const v of versions) {
    const from = path.join(SNAPSHOT_ROOT, v.courseId, v.version);
    await fs.cp(from, path.join(SEED, "snapshots", v.courseId, v.version), { recursive: true });
  }
  // Published versions are read-only on disk; the seed's copies are files in
  // a working tree, edited and replaced like any other.
  if (versions.length) await chmodTreeWritable(path.join(SEED, "snapshots"));
  console.log(`snapshots: ${versions.length} version(s)`);

  // 3. Source files the rows point at, and only the pictures they use: a
  //    page dropped from a course leaves its pictures behind on disk.
  const uploadRoot = path.resolve(process.env.UPLOAD_ROOT ?? path.join(REPO_ROOT, "data/uploads"));
  let files = 0;
  let pictures = 0;
  for (const s of await db.query.courseSources.findMany({ columns: { courseId: true, uri: true } })) {
    const abs = path.resolve(uploadRoot, s.uri);
    if (!abs.startsWith(uploadRoot + path.sep)) continue;
    const text = await fs.readFile(abs, "utf8").catch(() => null);
    if (text === null) continue;
    const to = path.join(SEED, "uploads", s.uri);
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.writeFile(to, text, "utf8");
    files++;
    for (const ref of imageRefs(text)) {
      const name = imageFileName(ref.id);
      const picture = path.join(uploadRoot, s.courseId, "images", name);
      const dest = path.join(SEED, "uploads", s.courseId, "images", name);
      if (await fs.access(dest).then(() => true, () => false)) continue;
      if (!(await fs.access(picture).then(() => true, () => false))) continue;
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.copyFile(picture, dest);
      pictures++;
    }
  }
  console.log(`uploads: ${files} source file(s), ${pictures} picture(s)`);
  console.log(`left out: ${ACTIVITY.join(", ")}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
