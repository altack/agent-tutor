/**
 * Three ports, one adapter. Everything above this line stays runtime-agnostic —
 * which is what §9.2 wanted, applied to the right number of ports.
 *
 * If Boxlite has to go, the blast radius is `boxlite.ts`. The documented
 * escape hatches, in order: reuse a warm box per learner session (already the
 * design, not a fallback), Boxlite snapshots, then nsjail behind these
 * unchanged interfaces.
 */
export type {
  GraderSandbox,
  GradeInput,
  GradeResult,
} from "./grader";
export { GRADER_LIMITS } from "./grader";
export type { BuilderSandbox, BuildInput, BuildResult } from "./builder";
export { BUILDER_LIMITS } from "./builder";
export type { FigureWorkshop, Workshop, WorkshopInput, WorkshopRun } from "./workshop";
export { WORKSHOP_LIMITS } from "./workshop";
export {
  graderSandbox,
  builderSandbox,
  figureWorkshop,
  sandboxEnabled,
  SandboxUnavailableError,
} from "./boxlite";
