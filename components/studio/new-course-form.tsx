"use client";

import { useActionState, useState } from "react";
import { ArrowRightIcon, InfoIcon, WarningCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { createCourse, type StudioState } from "@/app/actions/studio";

const initial: StudioState = { error: null };

const LEVELS = [
  { id: "beginner", title: "Beginner", sub: "No assumed vocabulary" },
  { id: "intermediate", title: "Intermediate", sub: "Knows the basics already" },
  { id: "advanced", title: "Advanced", sub: "Wants the specifics, not the framing" },
] as const;

const EXAMPLES = [
  "Row-level security in Postgres, for application developers",
  "Our deployment runbook, so a new engineer can ship in week one",
  "Reading a balance sheet without an accounting background",
];

/**
 * Step one of Guided Mode.
 *
 * It creates the real course row rather than holding a draft in memory, which
 * is what makes "switch to Advanced Mode at any point" true instead of a
 * promise: from here on, every answer is already saved.
 */
export function NewCourseForm({ from }: { from?: string }) {
  const [state, action, pending] = useActionState(createCourse, initial);
  const [level, setLevel] = useState<(typeof LEVELS)[number]["id"]>("intermediate");
  const [name, setName] = useState("");

  return (
    <form action={action} className="stack-6">
      <input type="hidden" name="difficulty" value={level} />
      <input type="hidden" name="mode" value="guided" />
      {from && <input type="hidden" name="from" value={from} />}

      <div className="field">
        <label className="field-label" htmlFor="course-name">
          What do you want to teach?
        </label>
        <input
          id="course-name"
          name="name"
          className="input"
          required
          minLength={3}
          maxLength={120}
          autoFocus
          value={name}
          placeholder="Row-level security in Postgres"
          onChange={(e) => setName(e.target.value)}
        />
        <span className="field-hint">
          You can rename it later. The builder often suggests a better title once
          it has read your material.
        </span>
      </div>

      {!name && (
        <div className="stack-2">
          <p className="micro faint">For example</p>
          {EXAMPLES.map((e) => (
            <button
              key={e}
              type="button"
              className="ask-example"
              style={{ border: "1px solid var(--line)", borderRadius: "var(--r-control)" }}
              onClick={() => setName(e)}
            >
              <span className="truncate">{e}</span>
            </button>
          ))}
        </div>
      )}

      <div className="field">
        <label className="field-label" htmlFor="course-desc">
          What will someone be able to do afterwards?
        </label>
        <textarea
          id="course-desc"
          name="description"
          className="textarea"
          rows={3}
          required
          minLength={10}
          maxLength={600}
          placeholder="Write and debug policies on a real table, and know when RLS is the wrong tool."
        />
        <span className="field-hint">
          This is the only text a learner reads before deciding. It is also what
          the builder aims the curriculum at.
        </span>
      </div>

      <fieldset className="stack-3">
        <legend className="field-label" style={{ marginBottom: "var(--s3)" }}>
          Who is it for?
        </legend>
        <div className="choice-grid">
          {LEVELS.map((l) => (
            <button
              key={l.id}
              type="button"
              className="choice"
              aria-pressed={level === l.id}
              onClick={() => setLevel(l.id)}
            >
              <span className="choice-title">{l.title}</span>
              <span className="choice-sub">{l.sub}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {state.error && (
        <p className="notice notice-danger" role="alert">
          <WarningCircleIcon size={16} />
          <span>{state.error}</span>
        </p>
      )}

      <p className="notice">
        <InfoIcon size={16} />
        <span>
          Nothing is generated yet. The next step is bringing the material, and
          you can stop at any point without losing what you have entered.
        </span>
      </p>

      <div className="row">
        <button type="submit" className="btn btn-primary btn-lg" disabled={pending}>
          {pending ? "Creating" : "Continue"}
          {!pending && <ArrowRightIcon size={17} weight="bold" />}
        </button>
      </div>
    </form>
  );
}
