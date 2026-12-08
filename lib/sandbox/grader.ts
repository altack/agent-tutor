/**
 * GraderSandbox — many short runs, network denied, learner code only.
 *
 * Replaces half of §9.2's single `Sandbox` port. That port had `write` / `exec`
 * / `dispose`, which is a *session* shape, and a session-shaped port invites a
 * session-shaped implementation — which is how a grading job ended up specified
 * on a Kubernetes cluster platform. Grading and course building have almost
 * nothing in common:
 *
 *              | grading                  | building
 *   frequency  | thousands/day            | once per publish
 *   duration   | seconds                  | minutes
 *   authority  | one pinned harness       | broad: reads, writes, fetches
 *   input      | learner code (authed)    | creator PDFs/URLs (injection surface)
 *   network    | none                     | allowlisted egress
 *
 * So this is deliberately a one-shot call, not write/exec/dispose.
 */

export interface GradeInput {
  /**
   * The learner's tutor session. The adapter keeps ONE warm box per session and
   * reuses it across submissions.
   *
   * This is not an optimisation bolted on later — it is the measured design.
   * On the reference hardware a Boxlite box costs 602ms to boot warm and 7ms to
   * exec into once running. Booting per submission pays 602ms every time the
   * learner hits Run; booting per session pays it once. The boundary that has
   * to hold is between *learners*, not between one learner's own attempts, so
   * nothing about isolation is given up.
   */
  sessionId: string;
  /**
   * Written into the box's working directory before the command runs: the
   * learner's submission, and for an exercise with `testCode`, the course's
   * test file beside it. Never anything the model wrote as a test.
   */
  files: Record<string, string>;
  /**
   * Image NAME pinned to the course snapshot. It bakes the runtime: Node, the
   * course's packages, and the harness under /opt/agenttutor. Resolved to a
   * local OCI layout first, then the registry — see `images.ts`.
   */
  harnessImage: string;
  /** Command to run. Defaults to the image's own test entrypoint. */
  command?: string;
  timeoutMs: number;
}

export interface GradeResult {
  outcome: "passed" | "failed" | "timeout" | "oom" | "crash";
  tests: { name: string; passed: boolean; message?: string }[];
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface GraderSandbox {
  grade(input: GradeInput): Promise<GradeResult>;
  /**
   * Drop the warm box for a session. Called when the tutor session ends, and by
   * the idle reaper. Safe to call for a session that never graded anything.
   */
  release(sessionId: string): Promise<void>;
}

/** Per-workload configuration. Tight, and enforced by the adapter. */
export const GRADER_LIMITS = {
  /** MiB — the runtime's unit, not MB. */
  memoryMib: 512,
  cpus: 1,
  /** Hard ceiling regardless of what the exercise asks for. */
  maxTimeoutMs: 60_000,
  /** A session's box is torn down after this long with no submissions. */
  idleTtlMs: 15 * 60_000,
  /** Fork-bomb ceiling. A learner exercise needs a handful of processes. */
  maxProcesses: 128,
  maxOpenFiles: 1_024,
  /** 64 MiB. Enough for a build artifact, not enough to fill the host. */
  maxFileSizeBytes: 64 * 1024 * 1024,
};
