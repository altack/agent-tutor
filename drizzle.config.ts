import { defineConfig } from "drizzle-kit";

// Node 22 loads .env natively; drizzle-kit does not do it for us.
try {
  process.loadEnvFile?.(".env");
} catch {
  /* no .env — rely on the ambient environment */
}

export default defineConfig({
  schema: "./lib/db/schema.ts",
  out: "./lib/db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      "postgres://agenttutor:agenttutor@localhost:5432/agenttutor",
  },
  strict: true,
  verbose: true,
});
