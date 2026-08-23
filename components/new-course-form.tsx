"use client";

import { useActionState } from "react";
import { createCourse, type StudioState } from "@/app/actions/studio";

const initial: StudioState = { error: null };

export function NewCourseForm() {
  const [state, action, pending] = useActionState(createCourse, initial);

  return (
    <form action={action} className="card card-pad-lg">
      <div className="eyebrow" style={{ marginBottom: 12 }}>
        New course
      </div>

      <div className="field">
        <span className="label">Name</span>
        <input name="name" placeholder="Postgres for application developers" required />
      </div>

      <div className="field">
        <span className="label">One-line description</span>
        <textarea
          name="description"
          rows={2}
          placeholder="What someone will be able to do after taking it."
          required
        />
      </div>

      <div className="field">
        <span className="label">Level</span>
        <select name="difficulty" defaultValue="intermediate">
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
        </select>
        <span className="hint">
          You add source material next — nothing is generated until you build.
        </span>
      </div>

      {state.error && (
        <div className="notice bad small" role="alert" style={{ marginBottom: 14 }}>
          {state.error}
        </div>
      )}

      <button className="primary" type="submit" disabled={pending} style={{ width: "100%" }}>
        {pending ? "Creating…" : "Create course"}
      </button>
    </form>
  );
}
