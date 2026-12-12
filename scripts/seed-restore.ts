/**
 * Put `seed/` (saved by `pnpm seed:save`) back: its rows into an empty
 * schema, its snapshots and uploads into their trees. `pnpm db:reset` calls
 * this after recreating the schema. Development only.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import postgres from "postgres";

export interface SeedTarget {
  seed: string;
  databaseUrl: string;
  snapshotRoot: string;
  uploadRoot: string;
}

/** False when there is no seed to restore. */
export async function restoreSeed(t: SeedTarget): Promise<boolean> {
  const rows = await fs.readFile(path.join(t.seed, "db.sql"), "utf8").catch(() => null);
  if (rows === null) return false;

  const client = postgres(t.databaseUrl, { max: 1, onnotice: () => {} });
  try {
    // One transaction: a seed lands whole or not at all. Simple protocol,
    // because the file is many statements.
    await client.begin((tx) => tx.unsafe(rows).simple());
  } finally {
    await client.end();
  }
  await copyTree(path.join(t.seed, "snapshots"), t.snapshotRoot);
  await copyTree(path.join(t.seed, "uploads"), t.uploadRoot);
  return true;
}

/** Copy a seed tree into place; a missing tree is an empty one. */
async function copyTree(from: string, to: string): Promise<void> {
  if (!(await fs.access(from).then(() => true, () => false))) return;
  await fs.mkdir(to, { recursive: true });
  await fs.cp(from, to, { recursive: true });
}
