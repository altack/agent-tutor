"use client";

import Link from "next/link";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowSquareOutIcon,
  CheckIcon,
  FileTextIcon,
  HeadphonesIcon,
  LinkSimpleIcon,
  ShieldCheckIcon,
  SparkleIcon,
  TextAlignLeftIcon,
  UploadSimpleIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import { createFromGoal, matchGoal, type GoalState } from "@/app/actions/goal";
import type { CourseCard } from "@/lib/discovery";
import { courseTheme } from "@/lib/ui/course-theme";
import { CourseArt } from "@/components/ui/course-art";
import { CourseGlyph } from "@/components/ui/glyph";
import { themeOf } from "@/components/course/course-card";

const LEVELS = [
  { id: "new", title: "New to this", sub: "Every new word explained", badge: "Beginner" },
  { id: "some", title: "Some experience", sub: "Fill the gaps, skip the basics", badge: "Intermediate" },
  { id: "experienced", title: "Experienced", sub: "Skip the intro", badge: "Advanced" },
] as const;

const PACES = [
  { id: "weekend", title: "A weekend", sub: "Short and dense", label: "A weekend" },
  { id: "weeks", title: "A few weeks", sub: "A steady pace", label: "A few weeks" },
  { id: "ongoing", title: "As long as it takes", sub: "As deep as it needs", label: "Open-ended" },
] as const;

const IDEAS = [
  "How Postgres row-level security works",
  "Write my first Angular signal store",
  "Read a balance sheet with confidence",
  "Conversational Italian for a trip",
];

/** Mirrors `UPLOAD_ACCEPT` in lib/course/ingest.ts, which this client file cannot import. */
const ACCEPT =
  ".pdf,.png,.jpg,.jpeg,.webp,.gif,.md,.markdown,.txt,.rst,.adoc,.org,.ts,.tsx,.js,.jsx,.py,.rb,.go,.rs,.java,.kt,.cs,.sql,.sh,.yml,.yaml,.json,.toml,.html,.css";

const fileSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const STEPS = ["Goal", "Sources", "Shape"] as const;

type Source = "paste" | "link" | "files";
type Level = (typeof LEVELS)[number]["id"];
type Pace = (typeof PACES)[number]["id"];

/** The server's placeholder title, mirrored so the preview says the same. */
function workingTitle(goal: string): string {
  const clean = goal.replace(/\s+/g, " ").trim().replace(/^(teach me|help me|i want to)\s+/i, "");
  const short = clean.length > 58 ? `${clean.slice(0, 58).trimEnd()}...` : clean;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

const URL_LIKE = /^https?:\/\/[^\s/]+\.[^\s]+$/i;

/**
 * Making a course.
 *
 * Three steps on one form, so going back never loses anything, and the course
 * drawn beside them fills in as each answer lands. Matches from the catalogue
 * appear while the goal is typed: building takes minutes, and if something
 * already covers the goal the learner should see it before committing.
 */
export function CreateFlow({ initialGoal }: { initialGoal: string }) {
  const [state, action, pending] = useActionState<GoalState, FormData>(createFromGoal, { error: null });
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState(initialGoal);
  const [settled, setSettled] = useState(initialGoal);
  const [matches, setMatches] = useState<CourseCard[]>([]);
  const [source, setSource] = useState<Source>("paste");
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const [level, setLevel] = useState<Level>("some");
  const [pace, setPace] = useState<Pace>("weeks");
  const [narrate, setNarrate] = useState(false);

  const goalRef = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const headings = useRef<(HTMLHeadingElement | null)[]>([]);

  const goalOk = goal.trim().length >= 12;
  const has = { paste: text.trim().length >= 20, link: URL_LIKE.test(url.trim()), files: files.length > 0 };
  const sourceCount = Number(has.paste) + Number(has.link) + files.length;
  const materialOk = has.paste || has.link || has.files;

  // The preview's colours follow the goal once typing pauses, not per key.
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(goal), 600);
    return () => window.clearTimeout(t);
  }, [goal]);

  // Catalogue matches for the settled goal. A later answer wins.
  const asked = useRef(0);
  useEffect(() => {
    const q = settled.trim();
    if (q.length < 12) {
      setMatches([]);
      return;
    }
    const n = ++asked.current;
    void matchGoal(q)
      .then((found) => {
        if (n === asked.current) setMatches(found);
      })
      .catch(() => {});
  }, [settled]);

  // Grow the goal box with what is written in it.
  useEffect(() => {
    const el = goalRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
  }, [goal]);

  const go = (to: number) => {
    setStep(to);
    window.setTimeout(() => headings.current[to]?.focus(), 30);
  };

  const theme = useMemo(() => courseTheme(settled.trim().toLowerCase() || "new course", [settled]), [settled]);
  const title = goal.trim().length >= 4 ? workingTitle(goal) : "";

  // Files: the input is what submits, so additions and removals rebuild it.
  const setInputFiles = (list: File[]) => {
    const dt = new DataTransfer();
    for (const f of list) dt.items.add(f);
    if (fileInput.current) fileInput.current.files = dt.files;
    setFiles(Array.from(dt.files));
  };
  const addFiles = (incoming: FileList | null) => {
    if (!incoming?.length) return;
    const known = new Set(files.map((f) => `${f.name}:${f.size}`));
    setInputFiles([...files, ...Array.from(incoming).filter((f) => !known.has(`${f.name}:${f.size}`))]);
    setSource("files");
  };

  const sourceError = state.error && /source|material|fetch|url|read/i.test(state.error);

  return (
    <div className="make">
      <div className="make-main">
        <header className="make-head">
          <Link href="/dashboard" className="make-back">
            <ArrowLeftIcon size={15} /> Home
          </Link>
          <h1 className="pg-title">New course</h1>
          <p className="pg-sub">Answer three questions, then give it a few minutes.</p>
        </header>

        <ol className="make-steps" aria-label="Steps">
          {STEPS.map((label, i) => {
            const done = i < step;
            return (
              <li key={label} data-state={i === step ? "current" : done ? "done" : "todo"}>
                <button
                  type="button"
                  disabled={i > step}
                  onClick={() => go(i)}
                  aria-current={i === step ? "step" : undefined}
                >
                  <span className="make-step-n">{done ? <CheckIcon size={12} weight="bold" /> : i + 1}</span>
                  <span>{label}</span>
                </button>
              </li>
            );
          })}
        </ol>

        <form action={action} className="make-form">
          <input type="hidden" name="level" value={level} />
          <input type="hidden" name="pace" value={pace} />
          <input type="hidden" name="narrate" value={narrate ? "on" : ""} />

          {/* -- 1. Goal ---------------------------------------------------- */}
          <section className="make-step" hidden={step !== 0} aria-labelledby="make-h-0">
            <span className="ui-kicker">Step 1 of 3</span>
            <h2 id="make-h-0" tabIndex={-1} ref={(el) => void (headings.current[0] = el)}>
              What do you want to learn?
            </h2>
            <p className="make-lede">
              Say it like you&apos;d tell a friend. The more specific, the better the course.
            </p>

            <div className="make-goal">
              <label htmlFor="make-goal" className="sr-only">
                Your goal
              </label>
              <textarea
                id="make-goal"
                ref={goalRef}
                name="goal"
                rows={2}
                maxLength={600}
                autoFocus
                value={goal}
                placeholder="Understand row-level security well enough to lock down our multi-tenant app"
                onChange={(e) => setGoal(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (goalOk) go(1);
                  }
                }}
              />
              <span className="make-count" data-ok={goalOk || undefined}>
                {goalOk ? `${goal.trim().length}/600` : `${Math.max(0, 12 - goal.trim().length)} more characters`}
              </span>
            </div>

            {!goal.trim() && (
              <div className="make-ideas">
                {IDEAS.map((i) => (
                  <button key={i} type="button" className="ui-tag" onClick={() => setGoal(i)}>
                    <SparkleIcon size={12} weight="fill" />
                    {i}
                  </button>
                ))}
              </div>
            )}

            {matches.length > 0 && (
              <div className="make-matches ui-rise">
                <p className="make-matches-title">
                  <strong>Already here.</strong> Start one of these, or keep going to build your own.
                </p>
                <ul>
                  {matches.map((c) => {
                    const t = themeOf(c);
                    return (
                      <li key={c.id}>
                        <Link href={`/courses/${c.slug}`} className={`make-match tone-${t.tone}`}>
                          <span className="make-match-icon">
                            <CourseGlyph glyph={t.glyph} size="sm" />
                          </span>
                          <span className="make-match-text">
                            <strong>{c.name}</strong>
                            <span>
                              {c.totalLessons} lessons · by {c.creatorName}
                            </span>
                          </span>
                          <ArrowSquareOutIcon size={15} />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="make-foot">
              <span className="make-hint">
                <kbd className="ui-kbd">Enter</kbd> to continue
              </span>
              <button type="button" className="ui-btn primary lg" disabled={!goalOk} onClick={() => go(1)}>
                Continue <ArrowRightIcon size={16} weight="bold" />
              </button>
            </div>
          </section>

          {/* -- 2. Material ------------------------------------------------ */}
          <section
            className="make-step"
            hidden={step !== 1}
            aria-labelledby="make-h-1"
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) setOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            <span className="ui-kicker">Step 2 of 3</span>
            <h2 id="make-h-1" tabIndex={-1} ref={(el) => void (headings.current[1] = el)}>
              What should it teach from?
            </h2>
            <p className="make-lede">
              The course learns only from what you add here. That&apos;s what stops it from making things up. Mix as
              many sources as you like.
            </p>

            <div className="make-sources" role="group" aria-label="Kind of source">
              {(
                [
                  ["paste", "Paste text", "Notes, docs, a transcript", TextAlignLeftIcon],
                  ["link", "A web page", "Its text and its figures", LinkSimpleIcon],
                  ["files", "Files", "PDFs, pictures, text or code", FileTextIcon],
                ] as const
              ).map(([id, label, sub, Icon]) => (
                <button
                  key={id}
                  type="button"
                  className="make-source"
                  aria-pressed={source === id}
                  data-filled={has[id] || undefined}
                  onClick={() => setSource(id)}
                >
                  <span className="make-source-icon">
                    <Icon size={18} weight="bold" />
                  </span>
                  <span className="make-source-label">{label}</span>
                  <span className="make-source-sub">{sub}</span>
                  <span className="make-source-check" aria-hidden="true">
                    <CheckIcon size={11} weight="bold" />
                  </span>
                </button>
              ))}
            </div>

            {/* All three stay mounted so switching never loses input. */}
            <div className="make-panel" hidden={source !== "paste"}>
              <div className="ui-field">
                <label className="ui-label" htmlFor="make-text-title">
                  Name it
                </label>
                <input
                  id="make-text-title"
                  name="textTitle"
                  className="ui-input"
                  maxLength={200}
                  placeholder="Team runbook, chapter 4"
                />
              </div>
              <div className="ui-field">
                <label className="ui-label" htmlFor="make-text">
                  The text
                </label>
                <textarea
                  id="make-text"
                  name="text"
                  className="ui-textarea"
                  rows={9}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Paste notes, docs, markdown or a transcript."
                />
                <span className="ui-hint">
                  {text.trim().length === 0
                    ? "Paste as much as you have. Long is fine."
                    : has.paste
                      ? `${text.trim().split(/\s+/).length.toLocaleString()} words`
                      : "A little more than that, please."}
                </span>
              </div>
            </div>

            <div className="make-panel" hidden={source !== "link"}>
              <div className="ui-field">
                <label className="ui-label" htmlFor="make-url">
                  Page address
                </label>
                <input
                  id="make-url"
                  name="url"
                  className="ui-input"
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://www.postgresql.org/docs/current/ddl-rowsecurity.html"
                />
                <span className="ui-hint">
                  Public pages only. Pages that need JavaScript to show text come back empty.
                </span>
              </div>
            </div>

            <div className="make-panel" hidden={source !== "files"}>
              <div className="make-drop" data-over={over || undefined}>
                <span className="make-drop-icon">
                  <UploadSimpleIcon size={22} weight="bold" />
                </span>
                <strong>Drop files here</strong>
                <span>PDFs up to 30 MB, pictures up to 8 MB, text or code up to 2 MB. Figures in them are used in the lessons.</span>
                <button type="button" className="ui-btn outline sm" onClick={() => fileInput.current?.click()}>
                  Choose files
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  name="files"
                  multiple
                  accept={ACCEPT}
                  className="sr-only"
                  tabIndex={-1}
                  onChange={(e) => addFiles(e.target.files)}
                />
              </div>
              {files.length > 0 && (
                <ul className="make-files">
                  {files.map((f, i) => (
                    <li key={`${f.name}-${f.size}`} className="ui-rise">
                      <FileTextIcon size={16} />
                      <span className="make-file-name">{f.name}</span>
                      <span className="make-file-size">{fileSize(f.size)}</span>
                      <button
                        type="button"
                        className="ui-icon-btn plain sm"
                        aria-label={`Remove ${f.name}`}
                        onClick={() => setInputFiles(files.filter((_, j) => j !== i))}
                      >
                        <XIcon size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="make-foot">
              <button type="button" className="ui-btn ghost lg" onClick={() => go(0)}>
                <ArrowLeftIcon size={16} /> Back
              </button>
              <span className="make-grow" />
              <span className="make-hint">
                {materialOk ? `${sourceCount} source${sourceCount === 1 ? "" : "s"} ready` : "Add at least one source"}
              </span>
              <button type="button" className="ui-btn primary lg" disabled={!materialOk} onClick={() => go(2)}>
                Continue <ArrowRightIcon size={16} weight="bold" />
              </button>
            </div>
          </section>

          {/* -- 3. Shape --------------------------------------------------- */}
          <section className="make-step" hidden={step !== 2} aria-labelledby="make-h-2">
            <span className="ui-kicker">Step 3 of 3</span>
            <h2 id="make-h-2" tabIndex={-1} ref={(el) => void (headings.current[2] = el)}>
              Shape it to you
            </h2>
            <p className="make-lede">Each answer changes what gets written. The defaults suit most people.</p>

            <fieldset className="make-choices">
              <legend>Where are you starting from?</legend>
              <div>
                {LEVELS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    className="make-choice"
                    aria-pressed={level === l.id}
                    onClick={() => setLevel(l.id)}
                  >
                    <span className="make-choice-dot" aria-hidden="true" />
                    <strong>{l.title}</strong>
                    <span>{l.sub}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="make-choices">
              <legend>How much time do you have?</legend>
              <div>
                {PACES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="make-choice"
                    aria-pressed={pace === p.id}
                    onClick={() => setPace(p.id)}
                  >
                    <span className="make-choice-dot" aria-hidden="true" />
                    <strong>{p.title}</strong>
                    <span>{p.sub}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <button
              type="button"
              role="switch"
              aria-checked={narrate}
              className="make-audio"
              onClick={() => setNarrate((v) => !v)}
            >
              <span className="make-audio-icon" aria-hidden="true">
                <HeadphonesIcon size={20} weight="fill" />
              </span>
              <span className="make-audio-text">
                <strong>Narrate the lessons</strong>
                <span>
                  A voice reads each lesson with you, in step with the text. It&apos;s recorded after the course is
                  ready, one chapter at a time, so you can start right away. You can also add it later.
                </span>
              </span>
              <span className="make-switch" aria-hidden="true">
                <span />
              </span>
            </button>

            <div className="ui-field">
              <label className="ui-label" htmlFor="make-outcome">
                What does done look like? <span className="ui-faint">Optional</span>
              </label>
              <textarea
                id="make-outcome"
                name="outcome"
                className="ui-textarea"
                rows={2}
                maxLength={400}
                placeholder="I can build a small, working thing with it on my own, end to end."
              />
              <span className="ui-hint">A clear finish line shapes the course more than anything else here.</span>
            </div>

            {state.error && (
              <p className="make-alert" role="alert">
                <WarningCircleIcon size={16} weight="fill" />
                <span>
                  {state.error}
                  {sourceError && (
                    <>
                      {" "}
                      <button type="button" className="make-link" onClick={() => go(1)}>
                        Back to sources
                      </button>
                    </>
                  )}
                </span>
              </p>
            )}

            <div className="make-foot">
              <button type="button" className="ui-btn ghost lg" onClick={() => go(1)} disabled={pending}>
                <ArrowLeftIcon size={16} /> Back
              </button>
              <span className="make-grow" />
              <span className="make-hint">Usually two to four minutes</span>
              <button type="submit" className="ui-btn primary lg" disabled={pending || !goalOk || !materialOk}>
                {pending ? <span className="make-spinner" aria-hidden="true" /> : <SparkleIcon size={16} weight="fill" />}
                {pending ? "Starting the build" : "Build this course"}
              </button>
            </div>
          </section>
        </form>
      </div>

      <aside className="make-aside" aria-label="Preview">
        <div className="make-aside-inner">
          <span className="ui-kicker">Preview</span>
          <div className={`make-card tone-${theme.tone}`}>
            <CourseArt shape={theme.shape} className="make-card-art" />
            <span className="make-card-top">
              <CourseGlyph glyph={theme.glyph} />
              <span className="ui-badge">{LEVELS.find((l) => l.id === level)!.badge}</span>
            </span>
            <strong className="make-card-title" data-empty={!title || undefined}>
              {title || "Your course"}
            </strong>
            <span className="make-card-foot">
              <span>
                {PACES.find((p) => p.id === pace)!.label}
                {narrate ? " · Narrated" : ""}
              </span>
              <span>
                {sourceCount > 0 ? `${sourceCount} source${sourceCount === 1 ? "" : "s"}` : "No sources yet"}
              </span>
            </span>
          </div>

          <ul className="make-checks">
            <li data-done={goalOk || undefined}>
              <span>
                <CheckIcon size={10} weight="bold" />
              </span>
              A goal
            </li>
            <li data-done={materialOk || undefined}>
              <span>
                <CheckIcon size={10} weight="bold" />
              </span>
              Sources to teach from
            </li>
            <li data-done={step === 2 || undefined}>
              <span>
                <CheckIcon size={10} weight="bold" />
              </span>
              Level and pace
            </li>
          </ul>

          <div className="make-next">
            <p className="make-next-title">What happens next</p>
            <ol>
              <li>Your sources get read</li>
              <li>Lessons get planned around your goal</li>
              <li>Lessons, exercises and diagrams get written</li>
              <li>A second AI checks each lesson against your sources</li>
              {narrate && <li>Each chapter gets a voice, in the background</li>}
            </ol>
          </div>

          <p className="make-note">
            <ShieldCheckIcon size={15} weight="fill" />
            Finished courses go live in Explore so others can learn too. Unpublish any time from the course page.
          </p>
        </div>
      </aside>
    </div>
  );
}
