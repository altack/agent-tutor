import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error(
    "DATABASE_URL is not set. Copy .env.example to .env, then `docker compose up -d postgres`. " +
      "Next loads .env on its own; the tsx entry points (builder, seed scripts) " +
      "pass --env-file-if-exists=.env to do the same.",
  );
}

/**
 * One postgres.js pool per process. Next's dev server re-evaluates modules on
 * every hot reload, so the client is stashed on globalThis — without this you
 * accumulate a pool per edit until Postgres refuses connections.
 */
const globalForDb = globalThis as unknown as {
  __agentTutorSql?: ReturnType<typeof postgres>;
};

const client =
  globalForDb.__agentTutorSql ??
  postgres(url, {
    max: Number(process.env.PG_POOL_MAX ?? 10),
    // A tutor turn can hold a connection while Claude thinks. Idle timeout must
    // not reap a connection mid-turn.
    idle_timeout: 30,
    connect_timeout: 10,
  });

if (process.env.NODE_ENV !== "production") globalForDb.__agentTutorSql = client;

export const sql = client;
export const db = drizzle(client, { schema });
export { schema };
