"use client";

import { CheckIcon } from "@phosphor-icons/react/dist/ssr";

export interface WizardStep {
  id: string;
  title: string;
  short: string;
}

/**
 * The Guided Mode sequence.
 *
 * Six steps, each mapping to something the backend genuinely does with the
 * answer. There is no step that only collects a preference nothing reads.
 */
export const STEPS: WizardStep[] = [
  { id: "subject", title: "What do you want to teach?", short: "Subject" },
  { id: "material", title: "Bring your material", short: "Material" },
  { id: "shape", title: "Shape the course", short: "Shape" },
  { id: "build", title: "Build it", short: "Build" },
  { id: "review", title: "Review what came out", short: "Review" },
  { id: "publish", title: "Preview and publish", short: "Publish" },
];

export function WizardSteps({
  current,
  reached,
  onGo,
}: {
  current: number;
  /** Highest step unlocked so far. Later steps are visible but not reachable. */
  reached: number;
  onGo?: (index: number) => void;
}) {
  return (
    <ol style={{ listStyle: "none", display: "contents" }}>
      {STEPS.map((s, i) => {
        const state = i < current ? "done" : i === current ? "current" : "todo";
        const reachable = Boolean(onGo) && i <= reached;
        return (
          <li key={s.id} style={{ display: "contents" }}>
            <button
              type="button"
              className="wizard-step"
              data-state={state}
              disabled={!reachable}
              aria-current={state === "current" ? "step" : undefined}
              onClick={() => reachable && onGo?.(i)}
            >
              <span className="wizard-step-mark" aria-hidden="true">
                {state === "done" ? <CheckIcon size={11} weight="bold" /> : i + 1}
              </span>
              <span>{s.short}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
