import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

type Db = PostgresJsDatabase<typeof schema>;

/**
 * One postgres.js pool per process, opened by the first query rather than by
 * the import. Importing this module needs no database: `next build` loads
 * every route to read its settings, and an image is built without `.env`.
 *
 * The pool is kept on globalThis because Next's dev server re-evaluates
 * modules on every hot reload; without that you accumulate a pool per edit
 * until Postgres refuses connections. Only the pool: the Drizzle wrapper is
 * made per evaluation, from this evaluation's schema. Kept on globalThis too,
 * it went on reading the schema the server started with, and a column added
 * since came back from no query until the dev server restarted.
 */
const globalForDb = globalThis as unknown as { __agentTutorPool?: postgres.Sql };
let instance: Db | undefined;

function open(): Db {
  if (instance) return instance;
  return (instance = drizzle(pool(), { schema }));
}

function pool(): postgres.Sql {
  if (globalForDb.__agentTutorPool) return globalForDb.__agentTutorPool;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env, then `docker compose up -d postgres`. " +
        "Next loads .env on its own; the tsx entry points (builder, seed scripts) " +
        "pass --env-file-if-exists=.env to do the same.",
    );
  }
  const client = postgres(url, {
    max: Number(process.env.PG_POOL_MAX ?? 10),
    // A tutor turn can hold a connection while Claude thinks. Idle timeout must
    // not reap a connection mid-turn.
    idle_timeout: 30,
    connect_timeout: 10,
  });
  return (globalForDb.__agentTutorPool = client);
}

/** The database. Every property is the real one's, read when it is used. */
export const db = new Proxy({} as Db, {
  get(_, key) {
    const real = open();
    const value = Reflect.get(real, key, real);
    return typeof value === "function" && key !== "constructor" ? value.bind(real) : value;
  },
});

export { schema };
