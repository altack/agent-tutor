/**
 * The ONLY file that names the sandbox runtime.
 *
 * Both ports resolve here — the split in `grader.ts` / `builder.ts` is about
 * shape, not runtime. Boxlite backs both: an embeddable Rust library with a
 * Node SDK, OCI-native, hardware VM boundary, no daemon. That last property is
 * the one CubeSandbox lost between v0.1.1 (when the blueprint chose it) and
 * v0.6.0, where it became a five-component cluster platform.
 *
 * Stated plainly, because the tradeoff is easy to misremember: at ~500ms warm
 * boot **Boxlite is not faster than Docker** (500-2000ms). What it buys is a
 * hardware boundary on both paths — including the untrusted-creator-input path,
 * which previously had no isolation story at all — one runtime instead of two,
 * and an SDK in the backend's own language. nsjail is 25-100x faster and
 * remains the documented escape hatch behind these unchanged ports.
 *
 * Prerequisite: `/dev/kvm`. There is no software fallback and pretending
 * otherwise would mean silently running learner code on the host.
 *
 * Written against the real `@boxlite-ai/boxlite@0.9.7` surface, which differs
 * from the shorthand in the sandbox addendum in ways that all bite at runtime:
 * `memoryMib` not `memoryMb`; `volumes[{hostPath,guestPath,readOnly}]` not
 * `mounts`; `network:{mode,allowNet}` not a string; `exec(cmd, args, env, opts)`
 * with the command separate from its arguments and **`timeoutSecs`, not
 * milliseconds**; no `writeFile`; and no `start()` — a box is created lazily on
 * its first `exec`.
 */
import {
  BUILDER_LIMITS,
  type BuildInput,
  type BuildResult,
  type BuilderSandbox,
} from "./builder";
import {
  GRADER_LIMITS,
  type GradeInput,
  type GradeResult,
  type GraderSandbox,
} from "./grader";
import { localImageLayout } from "./images";
import {
  WORKSHOP_LIMITS,
  type FigureWorkshop,
  type Workshop,
  type WorkshopInput,
} from "./workshop";

const ENABLED = process.env.SANDBOX_ENABLED === "true";

/**
 * Host-side hardening, on by default.
 *
 * These are *not* the isolation boundary — that is KVM, and it holds either
 * way. They are defence in depth around the host-side shim. Both are disabled
 * only by explicit opt-out because some kernels reject Boxlite's seccomp filter
 * and kill the shim with SIGSYS (exit 159) before the VM ever enters: observed
 * on WSL2 kernel 6.18.33.2-microsoft-standard-WSL2, where the box starts fine
 * with either toggle off. Never set these in production to work around a
 * failure you have not diagnosed.
 */
const JAILER_ENABLED = process.env.BOXLITE_JAILER !== "false";
const SECCOMP_ENABLED = process.env.BOXLITE_SECCOMP !== "false";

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

interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

interface ExecOptions {
  cwd?: string;
  user?: string;
  /** SECONDS. The port speaks milliseconds; conversion happens in this file. */
  timeoutSecs?: number;
}

interface BoxHandle {
  exec(
    cmd: string,
    args?: string[],
    env?: Record<string, string>,
    options?: ExecOptions,
  ): Promise<ExecResult>;
  copyIn(hostPath: string, containerDest: string): Promise<void>;
  copyOut(containerSrc: string, hostDest: string): Promise<void>;
  stop(): Promise<void>;
}

interface SecuritySpec {
  jailerEnabled?: boolean;
  seccompEnabled?: boolean;
  maxProcesses?: number;
  maxOpenFiles?: number;
  maxFileSize?: number;
  maxCpuTime?: number;
}

interface BoxOptions {
  /** Registry reference. Ignored when `rootfsPath` is set. */
  image?: string;
  /** A local OCI layout directory, booted instead of pulling `image`. */
  rootfsPath?: string;
  memoryMib?: number;
  cpus?: number;
  name?: string;
  autoRemove?: boolean;
  reuseExisting?: boolean;
  workingDir?: string;
  env?: Record<string, string>;
  volumes?: { hostPath: string; guestPath: string; readOnly?: boolean }[];
  network?: { mode: "enabled" | "disabled"; allowNet?: string[] };
  /**
   * Real values never enter the guest. Boxlite substitutes them into outbound
   * HTTPS requests to the listed hosts, and guest code only ever sees the
   * placeholder — a stronger property than handing them over as environment
   * variables, which is what §15.3 originally assumed.
   */
  secrets?: { name: string; value: string; hosts?: string[]; placeholder?: string }[];
  security?: SecuritySpec;
}

type SimpleBoxCtor = new (options: BoxOptions) => BoxHandle;

let ctorPromise: Promise<SimpleBoxCtor> | null = null;

async function simpleBox(): Promise<SimpleBoxCtor> {
  if (!ENABLED) throw new SandboxUnavailableError("SANDBOX_ENABLED is not true");
  ctorPromise ??= import("@boxlite-ai/boxlite")
    .then((m) => {
      const ctor = (m as Record<string, unknown>).SimpleBox as SimpleBoxCtor | undefined;
      if (!ctor) throw new Error("@boxlite-ai/boxlite exports no SimpleBox");
      return ctor;
    })
    .catch((err) => {
      ctorPromise = null;
      throw new SandboxUnavailableError(String(err));
    });
  return ctorPromise;
}

/**
 * Where learner files land inside the box.
 *
 * NOT under `/tmp`: the SDK warns that copies into a tmpfs mount land behind
 * the mount and are silently invisible to the container. Silent is the problem —
 * a grading run against files that are not there reports a legitimate-looking
 * test failure.
 */
const WORKDIR = "/root/work";

const toSecs = (ms: number) => Math.max(1, Math.ceil(ms / 1000));

// --- Grader: one warm box per learner session -------------------------------

interface PooledBox {
  box: BoxHandle;
  image: string;
  timer: NodeJS.Timeout;
}

/**
 * Keyed by session, not by submission. ~500ms boot, single-digit-ms exec:
 * booting per submission would make boot ~98% of the sandbox budget for no
 * isolation gain, since every submission in a session comes from the same
 * learner. The boundary that has to hold is between learners.
 */
const pool = new Map<string, PooledBox>();

/** A course refresh can change the harness image mid-session; the key catches it. */
const poolKey = (sessionId: string, image: string) => `${sessionId}\u0000${image}`;

class BoxliteGrader implements GraderSandbox {
  async grade(input: GradeInput): Promise<GradeResult> {
    const started = Date.now();
    const timeoutMs = Math.min(input.timeoutMs, GRADER_LIMITS.maxTimeoutMs);

    let box: BoxHandle;
    try {
      box = await this.acquire(input.sessionId, input.harnessImage);
      await this.injectFiles(box, input.files);
    } catch (err) {
      await this.release(input.sessionId);
      return fail(err, timeoutMs, Date.now() - started);
    }

    try {
      const command = input.command ?? "npm run --silent test:harness";
      const res = await box.exec("sh", ["-lc", command], undefined, {
        cwd: WORKDIR,
        timeoutSecs: toSecs(timeoutMs),
      });
      return {
        ...classify(res, timeoutMs, Date.now() - started),
        durationMs: Date.now() - started,
      };
    } catch (err) {
      // A crashed box must not be reused — the next submission would inherit
      // whatever state killed it.
      await this.release(input.sessionId);
      return fail(err, timeoutMs, Date.now() - started);
    }
  }

  async release(sessionId: string): Promise<void> {
    for (const [key, entry] of pool) {
      if (!key.startsWith(`${sessionId}\u0000`)) continue;
      pool.delete(key);
      clearTimeout(entry.timer);
      await entry.box.stop().catch(() => {});
    }
  }

  private async acquire(sessionId: string, image: string): Promise<BoxHandle> {
    const key = poolKey(sessionId, image);
    const existing = pool.get(key);
    if (existing) {
      existing.timer.refresh();
      return existing.box;
    }

    // A new image for this session means the old box is stale. Drop it.
    await this.release(sessionId);

    const SimpleBox = await simpleBox();
    // A layout built on this machine by `pnpm grader:image` wins over the
    // registry: see lib/sandbox/images.ts.
    const layout = localImageLayout(image);
    const box = new SimpleBox({
      ...(layout ? { rootfsPath: layout } : { image }),
      memoryMib: GRADER_LIMITS.memoryMib,
      cpus: GRADER_LIMITS.cpus,
      // Learner code has nothing legitimate to reach.
      network: { mode: "disabled" },
      // No host path is ever mounted; files are copied in instead.
      volumes: [],
      // NOT `workingDir: WORKDIR`. The working directory is applied when the
      // container is created, before anything has had a chance to create it,
      // and a non-existent path fails container creation outright — reported as
      // an opaque "exec process failed ... failed to unix syscall". The workdir
      // is made below and passed per-exec as `cwd` instead.
      autoRemove: true,
      security: {
        jailerEnabled: JAILER_ENABLED,
        seccompEnabled: SECCOMP_ENABLED,
        maxProcesses: GRADER_LIMITS.maxProcesses,
        maxOpenFiles: GRADER_LIMITS.maxOpenFiles,
        maxFileSize: GRADER_LIMITS.maxFileSizeBytes,
      },
    });

    // The box is created lazily on first exec, so pay the boot here rather than
    // inside the first graded submission. This also creates the workdir.
    await box.exec("mkdir", ["-p", WORKDIR]);

    const timer = setTimeout(() => {
      void this.release(sessionId);
    }, GRADER_LIMITS.idleTtlMs);
    timer.unref?.();

    pool.set(key, { box, image, timer });
    return box;
  }

  /**
   * There is no `writeFile` on the SDK, and `copyIn` would mean staging learner
   * code on the host filesystem first. Piping base64 through the shell keeps
   * the host out of it entirely.
   *
   * The payload rides in as a POSITIONAL PARAMETER, never interpolated into the
   * script text — learner source is attacker-controlled and quoting it into a
   * command line is how a submission escapes into the grader.
   */
  private async injectFiles(
    box: BoxHandle,
    files: Record<string, string>,
  ): Promise<void> {
    for (const [rel, contents] of Object.entries(files)) {
      if (rel.includes("..") || rel.startsWith("/") || rel.includes("\0")) {
        throw new Error(`refusing to write outside the workdir: ${rel}`);
      }
      const b64 = Buffer.from(contents, "utf8").toString("base64");
      const res = await box.exec(
        "sh",
        [
          "-c",
          'mkdir -p "$(dirname "$2")" && printf %s "$1" | base64 -d > "$2"',
          "inject",
          b64,
          `${WORKDIR}/${rel}`,
        ],
        undefined,
        { timeoutSecs: 15 },
      );
      if (res.exitCode !== 0) {
        throw new Error(`failed to inject ${rel}: ${res.stderr || res.stdout}`);
      }
    }
  }
}

function fail(err: unknown, timeoutMs: number, durationMs: number): GradeResult {
  const text = String(err);
  return {
    outcome: /timed? ?out|timeout/i.test(text) || durationMs >= timeoutMs ? "timeout" : "crash",
    tests: [],
    stdout: "",
    stderr: text,
    durationMs,
  };
}

/**
 * Parse the harness output. The grader image is expected to emit a JSON line
 * prefixed `AGENTTUTOR_RESULT:` — anything else is treated as a plain pass/fail
 * on the exit code, so a course whose harness predates the convention still
 * grades, it just reports no per-test detail.
 *
 * The LAST marker counts, not the first. grader/harness/reporter.mjs prints
 * its marker after everything else and indents learner output so it cannot
 * start a line with one, but a harness is image-specific and this parser is
 * not; reading from the end is what keeps an earlier line from speaking for
 * the run.
 *
 * Exported for tests.
 */
export function classify(
  res: ExecResult,
  timeoutMs: number,
  elapsedMs: number,
): Omit<GradeResult, "durationMs"> {
  const marker = res.stdout
    .split("\n")
    .findLast((l) => l.startsWith("AGENTTUTOR_RESULT:"));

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

  // A reported failure outranks a clean exit. node:test exits 0 when a test
  // file passes without running a single test, which is what learner code
  // calling process.exit(0) at import looks like; the reporter turns that into
  // a failing row, and the row has to win.
  if (outcome === "passed" && tests.some((t) => !t.passed)) outcome = "failed";

  return { outcome, tests, stdout: res.stdout, stderr: res.stderr };
}

// --- Builder: one box per publish -------------------------------------------

class BoxliteBuilder implements BuilderSandbox {
  async build(input: BuildInput): Promise<BuildResult> {
    const timeoutMs = Math.min(input.timeoutMs, BUILDER_LIMITS.maxTimeoutMs);
    const SimpleBox = await simpleBox();

    const box = new SimpleBox({
      image: input.builderImage,
      memoryMib: BUILDER_LIMITS.memoryMib,
      cpus: BUILDER_LIMITS.cpus,
      network: { mode: "enabled", allowNet: input.egressAllowlist },
      volumes: [
        // UNTRUSTED. Read-only is not paranoia: a build that can rewrite its
        // own sources can rewrite the provenance the refresh flow trusts.
        { hostPath: input.sourcesDir, guestPath: "/sources", readOnly: true },
        { hostPath: input.snapshotDir, guestPath: "/snapshot" },
      ],
      // Secret VALUES never enter the guest — Boxlite substitutes them into
      // outbound HTTPS to the allowlisted hosts and the build only ever sees a
      // placeholder. Nothing under /sources can read them off disk or out of
      // the environment, which is the whole point on the injection path.
      secrets: Object.entries(input.secrets).map(([name, value]) => ({
        name,
        value,
        hosts: input.egressAllowlist,
      })),
      autoRemove: true,
      workingDir: "/snapshot",
      security: { jailerEnabled: JAILER_ENABLED, seccompEnabled: SECCOMP_ENABLED },
    });

    try {
      const res = await box.exec("sh", ["-lc", "node /app/build.js"], undefined, {
        cwd: "/snapshot",
        timeoutSecs: toSecs(timeoutMs),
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
        outcome: /timed? ?out|timeout/i.test(String(err)) ? "timeout" : "failed",
        snapshotVersion: null,
        log: String(err),
      };
    } finally {
      await box.stop().catch(() => {});
    }
  }
}

// --- Figure workshop: one box per command ------------------------------------

class BoxliteWorkshop implements FigureWorkshop {
  open(input: WorkshopInput): Workshop {
    return {
      run: async (command, timeoutMs) => {
        const limit = Math.min(timeoutMs, WORKSHOP_LIMITS.maxTimeoutMs);
        const started = Date.now();
        const SimpleBox = await simpleBox();
        const layout = localImageLayout(input.image);
        // A fresh box per command, on purpose: see lib/sandbox/workshop.ts.
        const box = new SimpleBox({
          ...(layout ? { rootfsPath: layout } : { image: input.image }),
          memoryMib: WORKSHOP_LIMITS.memoryMib,
          cpus: WORKSHOP_LIMITS.cpus,
          network: { mode: "disabled" },
          volumes: [
            { hostPath: input.skillDir, guestPath: "/skill", readOnly: true },
            { hostPath: input.workDir, guestPath: "/work" },
          ],
          autoRemove: true,
          security: {
            jailerEnabled: JAILER_ENABLED,
            seccompEnabled: SECCOMP_ENABLED,
            maxProcesses: WORKSHOP_LIMITS.maxProcesses,
            maxOpenFiles: WORKSHOP_LIMITS.maxOpenFiles,
            maxFileSize: WORKSHOP_LIMITS.maxFileSizeBytes,
          },
        });
        try {
          // The command rides in as a positional parameter, as learner code
          // does in the grader, so nothing is quoted into a script by hand.
          const res = await box.exec("sh", ["-c", 'cd /work && eval "$1"', "workshop", command], undefined, {
            timeoutSecs: toSecs(limit),
          });
          const durationMs = Date.now() - started;
          return { ...res, durationMs, timedOut: durationMs >= limit };
        } catch (err) {
          const durationMs = Date.now() - started;
          const text = String(err);
          return {
            exitCode: -1,
            stdout: "",
            stderr: text,
            durationMs,
            timedOut: /timed? ?out|timeout/i.test(text) || durationMs >= limit,
          };
        } finally {
          await box.stop().catch(() => {});
        }
      },
    };
  }
}

export const graderSandbox: GraderSandbox = new BoxliteGrader();
export const builderSandbox: BuilderSandbox = new BoxliteBuilder();
export const figureWorkshop: FigureWorkshop = new BoxliteWorkshop();
export const sandboxEnabled = ENABLED;
