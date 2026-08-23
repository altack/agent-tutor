/**
 * BuilderSandbox — rare, long-running, broad authority, egress allowlist.
 *
 * The other half of the split described in `grader.ts`. This is the platform's
 * only path where untrusted input meets broad authority: creator-supplied PDFs,
 * URLs and repos are read by an agent that can write files and reach the
 * network. §15.3 treats that as an injection surface; this port is where the
 * containment lives.
 *
 * It runs once per course publish, so the ~600ms boot and even a multi-minute
 * run cost nothing worth optimising.
 */

export interface BuildInput {
  builderImage: string;
  /** Creator uploads, mounted :ro. UNTRUSTED. */
  sourcesDir: string;
  /** The only :rw mount. Becomes the new immutable version directory. */
  snapshotDir: string;
  /** Hostnames the builder may reach. Everything else is denied. */
  egressAllowlist: string[];
  /**
   * Name to value. The VALUES never enter the guest: the runtime substitutes
   * them into outbound HTTPS to the allowlisted hosts, and build code only ever
   * sees a placeholder. Stronger than the environment-variable delivery §15.3
   * assumed — nothing under `sourcesDir` can read a secret off disk or out of
   * the environment, which matters because that directory is the injection
   * surface.
   */
  secrets: Record<string, string>;
  timeoutMs: number;
}

export interface BuildResult {
  outcome: "ok" | "timeout" | "failed";
  snapshotVersion: string | null;
  log: string;
}

export interface BuilderSandbox {
  build(input: BuildInput): Promise<BuildResult>;
}

export const BUILDER_LIMITS = {
  /** MiB — the runtime's unit, not MB. */
  memoryMib: 4_096,
  cpus: 4,
  maxTimeoutMs: 30 * 60_000,
  /**
   * The default allowlist. A course whose sources live elsewhere widens this
   * explicitly at publish time — never by the builder agent deciding it needs
   * to, which would be the injection paying off.
   */
  defaultEgress: ["api.anthropic.com", "registry.npmjs.org"],
};
