"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  HammerIcon,
  InfoIcon,
  SlidersIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { requestBuild, type StudioState } from "@/app/actions/studio";
import { SourceLibrary, type SourceRow } from "@/components/studio/source-library";
import { STEPS, WizardSteps } from "@/components/studio/wizard-steps";

const initial: StudioState = { error: null };

const LENGTH = [
  { id: "short", title: "Short", sub: "Under eight lessons", line: "Keep it under eight lessons. Prefer fewer, denser lessons." },
  { id: "standard", title: "Standard", sub: "Whatever the material needs", line: "" },
  { id: "thorough", title: "Thorough", sub: "Cover everything in the sources", line: "Cover the source material thoroughly, even if that makes the course long." },
] as const;

const PRACTICE = [
  {
    id: "exercises",
    title: "With exercises",
    sub: "Where the sources support one",
    line: "Give lessons a practical exercise wherever the mapped sources genuinely support one.",
  },
  {
    id: "reading",
    title: "Reading only",
    sub: "No graded work",
    line: "Do not add exercises. This course is for reading and discussion.",
  },
] as const;

const APPROACH = [
  {
    id: "code",
    title: "Show it first",
    sub: "Example before explanation",
    line: "Lead every concept with a concrete example, then explain it.",
  },
  {
    id: "concept",
    title: "Explain it first",
    sub: "Idea before example",
    line: "Establish the idea before showing an example of it.",
  },
] as const;

export interface GuideProps {
  courseId: string;
  courseName: string;
  sources: SourceRow[];
  hasBuilt: boolean;
  building: boolean;
  /** Preselects the ingestion tab when arriving from a Studio shortcut. */
  from?: string;
}

/**
 * Guided Mode, steps two onward.
 *
 * It runs against the real course row, which is what makes leaving safe: every
 * answer so far is already stored, so switching to Advanced Mode is a
 * navigation rather than a migration. Nothing here is a wizard-only draft.
 */
export function Guide({ courseId, courseName, sources, hasBuilt, building, from }: GuideProps) {
  const [step, setStep] = useState(1);
  const [length, setLength] = useState<(typeof LENGTH)[number]["id"]>("standard");
  const [practice, setPractice] = useState<(typeof PRACTICE)[number]["id"]>("exercises");
  const [approach, setApproach] = useState<(typeof APPROACH)[number]["id"]>("code");
  const [state, action, pending] = useActionState(requestBuild, initial);

  // Arriving with material already attached means step two is done; drop the
  // creator straight into shaping rather than making them confirm.
  useEffect(() => {
    if (sources.length > 0 && step === 1 && from === undefined) setStep(1);
  }, [sources.length, step, from]);

  const instructions = [
    LENGTH.find((l) => l.id === length)?.line,
    PRACTICE.find((p) => p.id === practice)?.line,
    APPROACH.find((a) => a.id === approach)?.line,
  ]
    .filter(Boolean)
    .join("\n");

  const reached = sources.length > 0 ? (hasBuilt ? 3 : 2) : 1;

  return (
    <div className="wizard">
      <div className="wizard-steps">
        <WizardSteps current={step} reached={reached} onGo={setStep} />
      </div>

      <div className="wizard-panel" key={step}>
        <div className="row">
          <Link href={`/studio/${courseId}`} className="btn btn-quiet btn-sm">
            <SlidersIcon size={14} />
            Switch to Advanced Mode
          </Link>
        </div>

        {step === 1 && (
          <>
            <h2>{STEPS[1]?.title}</h2>
            <p className="wizard-why">
              <InfoIcon size={15} />
              <span>
                This is the only thing lessons can be written from. Studio takes
                an inventory of what you give it, plans the curriculum against
                that inventory, and writes each lesson from the sources that
                lesson maps to. Where the material is silent, the lesson says so
                rather than filling the gap.
              </span>
            </p>

            <SourceLibrary courseId={courseId} sources={sources} />

            <div className="wizard-foot">
              <button
                type="button"
                className="btn btn-primary"
                disabled={sources.length === 0}
                onClick={() => setStep(2)}
              >
                Continue
                <ArrowRightIcon size={16} weight="bold" />
              </button>
              {sources.length === 0 && (
                <span className="small faint">Add at least one source to continue.</span>
              )}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h2>{STEPS[2]?.title}</h2>
            <p className="wizard-why">
              <InfoIcon size={15} />
              <span>
                These steer how the curriculum is planned. They never become
                lesson content. Sensible defaults are already chosen, so skipping
                straight through is a reasonable thing to do.
              </span>
            </p>

            <fieldset className="stack-3">
              <legend className="field-label" style={{ marginBottom: "var(--s3)" }}>
                How long should it be?
              </legend>
              <div className="choice-grid">
                {LENGTH.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    className="choice"
                    aria-pressed={length === l.id}
                    onClick={() => setLength(l.id)}
                  >
                    <span className="choice-title">{l.title}</span>
                    <span className="choice-sub">{l.sub}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="stack-3">
              <legend className="field-label" style={{ marginBottom: "var(--s3)" }}>
                Should learners practise?
              </legend>
              <div className="choice-grid">
                {PRACTICE.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="choice"
                    aria-pressed={practice === p.id}
                    onClick={() => setPractice(p.id)}
                  >
                    <span className="choice-title">{p.title}</span>
                    <span className="choice-sub">{p.sub}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="stack-3">
              <legend className="field-label" style={{ marginBottom: "var(--s3)" }}>
                Which comes first?
              </legend>
              <div className="choice-grid">
                {APPROACH.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className="choice"
                    aria-pressed={approach === a.id}
                    onClick={() => setApproach(a.id)}
                  >
                    <span className="choice-title">{a.title}</span>
                    <span className="choice-sub">{a.sub}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="wizard-foot">
              <button type="button" className="btn btn-quiet" onClick={() => setStep(1)}>
                <ArrowLeftIcon size={15} />
                Back
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setStep(3)}>
                Continue
                <ArrowRightIcon size={16} weight="bold" />
              </button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h2>{STEPS[3]?.title}</h2>
            <p className="wizard-why">
              <InfoIcon size={15} />
              <span>
                Building takes a few minutes and runs on the server, so you can
                close this. It produces an immutable version; building again
                later makes a new one and leaves this one alone.
              </span>
            </p>

            <div className="stack-3">
              <h3 className="title-s">What Studio will do</h3>
              <dl className="spec">
                <div className="spec-row">
                  <dt>Course</dt>
                  <dd>{courseName}</dd>
                </div>
                <div className="spec-row">
                  <dt>Sources</dt>
                  <dd>{sources.length}</dd>
                </div>
                <div className="spec-row">
                  <dt>Length</dt>
                  <dd>{LENGTH.find((l) => l.id === length)?.title}</dd>
                </div>
                <div className="spec-row">
                  <dt>Practice</dt>
                  <dd>{PRACTICE.find((p) => p.id === practice)?.title}</dd>
                </div>
                <div className="spec-row">
                  <dt>Order</dt>
                  <dd>{APPROACH.find((a) => a.id === approach)?.title}</dd>
                </div>
              </dl>
            </div>

            {state.error && (
              <p className="notice notice-danger" role="alert">
                <WarningCircleIcon size={16} />
                <span>{state.error}</span>
              </p>
            )}

            <form action={action} className="wizard-foot">
              <input type="hidden" name="courseId" value={courseId} />
              <input type="hidden" name="instructions" value={instructions} />
              <button type="button" className="btn btn-quiet" onClick={() => setStep(2)}>
                <ArrowLeftIcon size={15} />
                Back
              </button>
              <button
                type="submit"
                className="btn btn-primary btn-lg"
                disabled={pending || building || sources.length === 0}
              >
                <HammerIcon size={17} weight="bold" />
                {building ? "Already building" : pending ? "Starting" : "Build the course"}
              </button>
            </form>

            {building && (
              <Link href={`/build/${courseId}`} className="btn" style={{ justifySelf: "start" }}>
                Watch the build
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  );
}
