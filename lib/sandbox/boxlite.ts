/**
 * The ONLY file that names the sandbox runtime.
 *
 * Both ports resolve here — the split in `grader.ts` / `builder.ts` is about
 * shape, not runtime. Boxlite backs both: an embeddable Rust library with a
 * Node SDK, OCI-native, hardware VM boundary, no daemon. That last property is
 * the one CubeSandbox lost between v0.1.1 (when the blueprint chose it) and
 * v0.6.0, where it became a five-component cluster platform.
 *
 * Stated plainly, because the tradeoff is easy to misremember: at ~602ms warm
 * boot **Boxlite is not faster than Docker** (500-2000ms). What it buys is a
 * hardware boundary on both paths — including the untrusted-creator-input path,
 * which previously had no isolation story at all — one runtime instead of two,
 * and an SDK in the backend's own language. nsjail is 25-100x faster and
 * remains the documented escape hatch behind these unchanged ports.
 *
 * Prerequisite: `/dev/kvm`. There is no software fallback and pretending
 * otherwise would mean silently running learner code on the host.
 */
import { createHash } from "node:crypto";
import {
  GRADER_LIMITS,
  type GradeInput,
  type GradeResult,
  type GraderSandbox,
} from "./grader";
import {
  BUILDER_LIMITS,
  type BuildInput,
  type BuildResult,
  type BuilderSandbox,
} from "./builder";

const ENABLED = process.env.SANDBOX_ENABLED === "true";

export class SandboxUnavailableError extends Error {
  constructor(reason: string) {
    super(
      `sandbox unavailable: ${reason}. Set SANDBOX_ENABLED=true and expose /dev/kvm ` +
        `(compose.yaml passes the device through to the next and builder services).`,
    );
    this.name = "SandboxUnavailableError";
  }
}

// --- SDK surface ------------------------------------------------------------

/**
 * The slice of `@boxlite-ai/boxlite` this adapter uses, declared locally so a
 * change in the SDK surfaces as a type error in one file rather than as a
 * runtime failure spread across the app.
 */
interface BoxHandle {
  exec(
    cmd: string[],
    opts?: { timeoutMs?: number; cwd?: string; env?: Record<string, string> },
  ): Promise<{ stdout: string; stderr: string; exitCode: number }>;
  writeFile?(path: string, contents: string): Promise<void>;
  stop(): Promise<void>;
}

interface BoxOptions {
  image: string;
  memoryMb?: number;
  cpus?: number;
  network?: "none" | { allow: string[] };
  mounts?: { source: string; target: string; readonly?: boolean }[];
  env?: Record<string, string>;
}

type SimpleBoxCtor = new (opts: BoxOptions) => BoxHandle & {
  start?(): Promise<void>;
};

let ctorPromise: Promise<SimpleBoxCtor> | null = null;

async function simpleBox(): Promise<SimpleBoxCtor> {
  if (!ENABLED) throw new SandboxUnavailableError("SANDBOX_ENABLED is not true");
  ctorPromise ??= import("@boxlite-ai/boxlite")
    .then((m) => {
      const ctor = (m as Record<string, unknown>).SimpleBox as
        | SimpleBoxCtor
        | undefined;
      if (!ctor) throw new Error("@boxlite-ai/boxlite exports no SimpleBox");
      return ctor;
    })
    .catch((err) => {
      ctorPromise = null;
      throw new SandboxUnavailableError(String(err));
    });
  return ctorPromise;
}

// --- Grader: one warm box per learner session -------------------------------

interface PooledBox {
  box: BoxHandle;
  image: string;
  lastUsed: number;
  timer: NodeJS.Timeout;
}

/**
 * Keyed by session, not by submission. 602ms boot, 7ms exec: booting per
 * submission would make the boot 98% of the sandbox budget for no isolation
 * gain, since every submission in a session comes from the same learner.
 */
const pool = new Map<string, PooledBox>();

/** A course refresh can change the harness image mid-session; the key catches it. */
const poolKey = (sessionId: string, image: string) =>
  `${sessionId}:${createHash("sha256").update(image).digest("hex").slice(0, 12)}`;

class BoxliteGrader implements GraderSandbox {
  async grade(input: GradeInput): Promise<GradeResult> {
    const started = Date.now();
    const timeoutMs = Math.min(input.timeoutMs, GRADER_LIMITS.maxTimeoutMs);
    const box = await this.acquire(input.sessionId, input.harnessImage);

    try {
      // Files are written into the box, never mounted from the host. A mount
      // would be a host path reachable from learner code; a write is not.
      await this.injectFiles(box, input.files);

      const cmd = input.command
        ? ["/bin/sh", "-lc", input.command]
        : ["/bin/sh", "-lc", "npm run --silent test:harness"];
      const res = await box.exec(cmd, { timeoutMs, cwd: WORKDIR });

      return {
        ...classify(res, timeoutMs, Date.now() - started),
        durationMs: Date.now() - started,
      };
    } catch (err) {
      // A crashed box must not be reused — the next submission would inherit
      // whatever state killed it.
      await this.release(input.sessionId);
      return {
        outcome: /timed? ?out/i.test(String(err)) ? "timeout" : "crash",
        tests: [],
        stdout: "",
        stderr: String(err),
        durationMs: Date.now() - started,
      };
    }
  }

  async release(sessionId: string): Promise<void> {
    for (const [key, entry] of pool) {
      if (!key.startsWith(`${sessionId}:`)) continue;
      pool.delete(key);
      clearTimeout(entry.timer);
      await entry.box.stop().catch(() => {});
    }
  }

  private async acquire(sessionId: string, image: string): Promise<BoxHandle> {
    const key = poolKey(sessionId, image);
    const existing = pool.get(key);
    if (existing) {
      existing.lastUsed = Date.now();
      existing.timer.refresh();
      return existing.box;
    }

    // A new image for this session means the old box is stale. Drop it.
    await this.release(sessionId);

    const SimpleBox = await simpleBox();
    const box = new SimpleBox({
      image,
      memoryMb: GRADER_LIMITS.memoryMb,
      cpus: GRADER_LIMITS.cpus,
      network: GRADER_LIMITS.network, // "none"
      mounts: [],
    });
    await box.start?.();

    const timer = setTimeout(() => {
      void this.release(sessionId);
    }, GRADER_LIMITS.idleTtlMs);
    timer.unref?.();

    pool.set(key, { box, image, lastUsed: Date.now(), timer });
    return box;
  }

  private async injectFiles(
    box: BoxHandle,
    files: Record<string, string>,
  ): Promise<void> {
    for (const [rel, contents] of Object.entries(files)) {
      if (rel.includes("..") || rel.startsWith("/")) {
        throw new Error(`refusing to write outside the workdir: ${rel}`);
      }
      const target = `${WORKDIR}/${rel}`;
      if (box.writeFile) {
        await box.writeFile(target, contents);
        continue;
      }
      // Fallback for SDK builds without writeFile: base64 through the shell, so
      // no quoting in the learner's own source can break out of the command.
      const b64 = Buffer.from(contents, "utf8").toString("base64");
      await box.exec([
        "/bin/sh",
        "-lc",
        `mkdir -p "$(dirname '${target}')" && printf %s '${b64}' | base64 -d > '${target}'`,
      ]);
    }
  }
}

const WORKDIR = "/work";

/**
 * Parse the harness output. The grader image is expected to emit a JSON line
 * prefixed `AGENTTUTOR_RESULT:` — anything else is treated as a plain
 * pass/fail on the exit code, so a course whose harness predates the convention
 * still grades, it just reports no per-test detail.
 */
function classify(
  res: { stdout: string; stderr: string; exitCode: number },
  timeoutMs: number,
  elapsedMs: number,
): Omit<GradeResult, "durationMs"> {
  const marker = res.stdout
    .split("\n")
    .find((l) => l.startsWith("AGENTTUTOR_RESULT:"));

  let tests: GradeResult["tests"] = [];
  if (marker) {
    try {
      const parsed = JSON.parse(marker.slice("AGENTTUTOR_RESULT:".length));
      if (Array.isArray(parsed?.tests)) tests = parsed.tests;
    } catch {
      /* fall through to exit-code semantics */
    }
  }

  let outcome: GradeResult["outcome"];
  if (elapsedMs >= timeoutMs) outcome = "timeout";
  else if (res.exitCode === 137) outcome = "oom"; // 128 + SIGKILL
  else if (res.exitCode === 0) outcome = "passed";
  else if (res.exitCode === 1) outcome = "failed";
  else outcome = "crash";

  return { outcome, tests, stdout: res.stdout, stderr: res.stderr };
}

// --- Builder: one box per publish -------------------------------------------

class BoxliteBuilder implements BuilderSandbox {
  async build(input: BuildInput): Promise<BuildResult> {
    const timeoutMs = Math.min(input.timeoutMs, BUILDER_LIMITS.maxTimeoutMs);
    const SimpleBox = await simpleBox();

    const box = new SimpleBox({
      image: input.builderImage,
      memoryMb: BUILDER_LIMITS.memoryMb,
      cpus: BUILDER_LIMITS.cpus,
      network: { allow: input.egressAllowlist },
      mounts: [
        // UNTRUSTED. Read-only is not paranoia: a build that can rewrite its
        // own sources can rewrite the provenance the refresh flow trusts.
        { source: input.sourcesDir, target: "/sources", readonly: true },
        { source: input.snapshotDir, target: "/snapshot" },
      ],
      // Secrets ride in the environment, which the sandbox filesystem never
      // sees — so nothing in /sources can read them off disk.
      env: input.secrets,
    });
    await box.start?.();

    try {
      const res = await box.exec(["/bin/sh", "-lc", "node /app/build.js"], {
        timeoutMs,
        cwd: "/snapshot",
      });
      const version = res.stdout
        .split("\n")
        .find((l) => l.startsWith("AGENTTUTOR_VERSION:"))
        ?.slice("AGENTTUTOR_VERSION:".length)
        .trim();

      return {
        outcome: res.exitCode === 0 ? "ok" : "failed",
        snapshotVersion: version ?? null,
        log: `${res.stdout}\n${res.stderr}`.trim(),
      };
    } catch (err) {
      return {
        outcome: /timed? ?out/i.test(String(err)) ? "timeout" : "failed",
        snapshotVersion: null,
        log: String(err),
      };
    } finally {
      await box.stop().catch(() => {});
    }
  }
}

export const graderSandbox: GraderSandbox = new BoxliteGrader();
export const builderSandbox: BuilderSandbox = new BoxliteBuilder();
export const sandboxEnabled = ENABLED;
