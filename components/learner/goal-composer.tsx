"use client";

import { useActionState, useRef, useState } from "react";
import {
  ArrowRightIcon,
  FileTextIcon,
  InfoIcon,
  LinkSimpleIcon,
  TextAlignLeftIcon,
  UploadSimpleIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import { createFromGoal, type GoalState } from "@/app/actions/goal";

const initial: GoalState = { error: null };

const LEVELS = [
  { id: "new", title: "New to this", sub: "Define the vocabulary as you go" },
  { id: "some", title: "Some experience", sub: "Fill the gaps, skip the basics" },
  { id: "experienced", title: "Experienced", sub: "Just this material, no framing" },
] as const;

const PACES = [
  { id: "weekend", title: "A weekend", sub: "Short and dense" },
  { id: "weeks", title: "A few weeks", sub: "Steady, most courses land here" },
  { id: "ongoing", title: "As long as it takes", sub: "Depth over length" },
] as const;

type Tab = "paste" | "link" | "files";

const ACCEPT =
  ".md,.markdown,.txt,.rst,.adoc,.org,.ts,.tsx,.js,.jsx,.py,.rb,.go,.rs,.java,.kt,.cs,.sql,.sh,.yml,.yaml,.json,.toml,.html,.css";

/**
 * Turning a goal into a build.
 *
 * Structured choices rather than a conversation: three questions with real
 * defaults, then the material. Each answer says what it changes, so none of it
 * feels like a form to be endured.
 */
export function GoalComposer({ goal }: { goal: string }) {
  const [state, action, pending] = useActionState(createFromGoal, initial);
  const [level, setLevel] = useState<(typeof LEVELS)[number]["id"]>("some");
  const [pace, setPace] = useState<(typeof PACES)[number]["id"]>("weeks");
  const [tab, setTab] = useState<Tab>("paste");
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // The file input is the source of truth for the form submission, so the
  // visible list is kept in sync with it rather than tracked separately.
  const syncFiles = (list: FileList | null) => {
    setFiles(list ? Array.from(list) : []);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const dropped = e.dataTransfer.files;
    if (!dropped?.length || !fileInput.current) return;
    fileInput.current.files = dropped;
    syncFiles(dropped);
    setTab("files");
  };

  return (
    <form action={action} className="stack-6">
      <input type="hidden" name="goal" value={goal} />
      <input type="hidden" name="level" value={level} />
      <input type="hidden" name="pace" value={pace} />

      <fieldset className="stack-3">
        <legend className="title-m" style={{ marginBottom: "var(--s3)" }}>
          Where are you starting from?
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

      <fieldset className="stack-3">
        <legend className="title-m" style={{ marginBottom: "var(--s3)" }}>
          How much time do you have?
        </legend>
        <div className="choice-grid">
          {PACES.map((p) => (
            <button
              key={p.id}
              type="button"
              className="choice"
              aria-pressed={pace === p.id}
              onClick={() => setPace(p.id)}
            >
              <span className="choice-title">{p.title}</span>
              <span className="choice-sub">{p.sub}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="field">
        <label className="field-label" htmlFor="goal-outcome">
          What does done look like? <span className="faint strong">Optional</span>
        </label>
        <textarea
          id="goal-outcome"
          name="outcome"
          className="textarea"
          rows={2}
          maxLength={400}
          placeholder="I can write a script that pulls last week's numbers and emails them to me."
        />
        <span className="field-hint">
          A concrete finish line changes what gets taught more than anything else here.
        </span>
      </div>

      {/* Material. The honest constraint, stated as the feature it is. */}
      <div className="stack-4">
        <div>
          <h2 className="title-m">What should it teach from?</h2>
          <p className="small dim" style={{ marginTop: 4, maxWidth: "58ch" }}>
            Lessons are written only from material you provide. That is the rule
            that keeps a course from confidently teaching something that is not
            true. Bring docs, notes, a spec, a transcript, or a page you trust.
          </p>
        </div>

        <div className="segmented" role="group" aria-label="Source type">
          {(
            [
              ["paste", "Paste text", TextAlignLeftIcon],
              ["link", "From a link", LinkSimpleIcon],
              ["files", "Upload files", FileTextIcon],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
            >
              <Icon size={14} style={{ display: "inline", verticalAlign: "-2px", marginRight: 5 }} />
              {label}
            </button>
          ))}
        </div>

        {/* All three panels stay mounted so switching tabs never loses input.
            Hidden panels are display:none, which also removes them from the
            tab order. */}
        <div hidden={tab !== "paste"} className="stack-3">
          <div className="field">
            <label className="field-label" htmlFor="goal-text-title">
              Give it a name
            </label>
            <input
              id="goal-text-title"
              name="textTitle"
              className="input"
              maxLength={200}
              placeholder="Team runbook, chapter 4"
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="goal-text">
              Paste the material
            </label>
            <textarea
              id="goal-text"
              name="text"
              className="textarea"
              rows={9}
              placeholder="Paste markdown, notes, documentation, a transcript."
            />
          </div>
        </div>

        <div hidden={tab !== "link"} className="field">
          <label className="field-label" htmlFor="goal-url">
            Page address
          </label>
          <input
            id="goal-url"
            name="url"
            className="input"
            type="url"
            placeholder="https://www.postgresql.org/docs/current/ddl-rowsecurity.html"
          />
          <span className="field-hint">
            We fetch the page and keep the readable text. Public addresses only.
            A page that needs JavaScript to render will come back empty.
          </span>
        </div>

        <div hidden={tab !== "files"}>
          <div
            className="dropzone"
            data-over={over}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
          >
            <UploadSimpleIcon size={22} />
            <div className="stack-2" style={{ justifyItems: "center" }}>
              <p className="small strong">Drop files here</p>
              <p className="micro faint" style={{ maxWidth: "40ch" }}>
                Text and source files up to 2 MB each. PDF is not supported yet,
                so paste the text instead of uploading the file.
              </p>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => fileInput.current?.click()}>
              Choose files
            </button>
            <input
              ref={fileInput}
              type="file"
              name="files"
              multiple
              accept={ACCEPT}
              className="sr-only"
              onChange={(e) => syncFiles(e.target.files)}
            />
          </div>

          {files.length > 0 && (
            <ul className="sources" style={{ marginTop: "var(--s3)" }}>
              {files.map((f) => (
                <li className="source" key={f.name}>
                  <FileTextIcon size={15} />
                  <span className="source-name truncate">{f.name}</span>
                  <span className="source-meta">{Math.max(1, Math.round(f.size / 1024))} KB</span>
                  <span />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {state.error && (
        <p className="notice notice-danger" role="alert">
          <WarningCircleIcon size={16} />
          <span>{state.error}</span>
        </p>
      )}

      <div className="notice">
        <InfoIcon size={16} />
        <span>
          Courses built here are added to the catalogue when they finish, so
          other people can learn from them too. You can unpublish yours at any
          time from Studio.
        </span>
      </div>

      <div className="row">
        <button className="btn btn-primary btn-lg" type="submit" disabled={pending}>
          {pending ? "Starting the build" : "Build this course"}
          {!pending && <ArrowRightIcon size={17} weight="bold" />}
        </button>
        <span className="small faint">Usually two to four minutes.</span>
      </div>
    </form>
  );
}

/** Used by the goal page when the learner wants to clear the query. */
export function ClearGoal() {
  return (
    <a href="/dashboard" className="btn btn-quiet btn-sm" aria-label="Start over">
      <XIcon size={14} />
      Change it
    </a>
  );
}
