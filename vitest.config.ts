import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Next loads .env on its own and the tsx entry points pass
// --env-file-if-exists; vitest does neither. Without this, SEED_SOURCE_ROOT is
// unset and the seed-course suite silently SKIPS rather than fails — six green
// "passes" that never ran.
try {
  process.loadEnvFile?.(".env");
} catch {
  /* no .env — the affected suites skip, which is the intended fallback in CI */
}

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
