/**
 * FigureWorkshop — where the builder's figure agent runs the code it writes.
 *
 * The third shape beside `grader.ts` and `builder.ts`. The figure agent writes
 * Node build scripts against the Anatomy skill's kit (skills/anatomy) and runs
 * them to produce a figure page. That code is model-written from lesson text
 * that was itself written from creator material, so it is untrusted code, and
 * it never runs on the host:
 *
 *   - The skill is mounted read-only at /skill. The agent's files live in a
 *     host directory mounted read-write at /work, and nothing else is mounted.
 *   - No network. The kit is plain ESM with no dependencies; a build has
 *     nothing to fetch, so a build that tries is the injection paying off.
 *   - One fresh box per command. Nothing the guest starts outlives the command
 *     that started it, so the host can read and write /work between commands
 *     without a guest process racing it (see `safePath` in lib/course/figures.ts
 *     for why that matters: the guest can plant symlinks).
 */

export interface WorkshopInput {
  /** Image name; a local OCI layout of the same name wins (lib/sandbox/images.ts). */
  image: string;
  /** Host path of the skill, mounted read-only at /skill. */
  skillDir: string;
  /** Host path of the agent's working directory, mounted read-write at /work. */
  workDir: string;
}

export interface WorkshopRun {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
}

export interface Workshop {
  /** Run one shell command in a fresh box, cwd /work. */
  run(command: string, timeoutMs: number): Promise<WorkshopRun>;
}

export interface FigureWorkshop {
  open(input: WorkshopInput): Workshop;
}

export const WORKSHOP_LIMITS = {
  /** MiB. The kit's audit ray-casts every overlapping pair; give it room. */
  memoryMib: 2_048,
  cpus: 2,
  maxTimeoutMs: 5 * 60_000,
  maxProcesses: 128,
  maxOpenFiles: 512,
  /** Per file written in the guest. A figure page is well under 2 MB. */
  maxFileSizeBytes: 16 * 1024 * 1024,
};
