"use client";

import Link from "next/link";
import { type FormEvent, useActionState, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowsClockwiseIcon,
  ArrowSquareOutIcon,
  CheckIcon,
  FileTextIcon,
  GitBranchIcon,
  GlobeIcon,
  HeadphonesIcon,
  LinkSimpleIcon,
  PlusIcon,
  ShieldCheckIcon,
  SparkleIcon,
  TextAlignLeftIcon,
  UploadSimpleIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import {
  checkRepository,
  codeReaderStatus,
  createFromGoal,
  matchGoal,
  reviewGoal,
  type GoalState,
  type RepoAccess,
} from "@/app/actions/goal";
import { parseRepoUrl } from "@/lib/course/repo/url";
import type { ModelState } from "@/lib/course/repo/ollama";
import type { CourseCard } from "@/lib/discovery";
import { courseTheme } from "@/lib/ui/course-theme";
import { CourseArt } from "@/components/ui/course-art";
import { MAX_PAGES, pageKey } from "@/lib/course/page-key";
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

type Source = "paste" | "link" | "files" | "repo";
type Level = (typeof LEVELS)[number]["id"];
type Pace = (typeof PACES)[number]["id"];

const URL_LIKE = /^https?:\/\/[^\s/]+\.[^\s]+$/i;

const GOAL_MAX = 5_000;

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
  // Web pages: one box each, up to MAX_PAGES. Ids keep a box's focus and
  // text in place when one above it is removed.
  const [pages, setPages] = useState<{ id: number; url: string }[]>([{ id: 0, url: "" }]);
  const pageId = useRef(1);
  const pageInputs = useRef(new Map<number, HTMLInputElement>());
  const focusPage = useRef<number | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  // A repository: its address is checked as typed, and the host is asked
  // whether it needs a token before one is asked for.
  const [repoUrl, setRepoUrl] = useState("");
  const [repoToken, setRepoToken] = useState("");
  const [repoAck, setRepoAck] = useState(false);
  const [repoAccess, setRepoAccess] = useState<RepoAccess | "checking" | null>(null);
  // The local model that reads code: asked about when the panel opens, and
  // again every few seconds while it downloads.
  const [reader, setReader] = useState<ModelState | null>(null);
  const [over, setOver] = useState(false);
  const [level, setLevel] = useState<Level>("some");
  const [pace, setPace] = useState<Pace>("weeks");
  const [narrate, setNarrate] = useState(false);
  const [webLookup, setWebLookup] = useState(false);
  // Leaving step 1 checks the goal (Haiku): one that can't be built from
  // stops there with the reason; a usable one comes back with a title, and a
  // level and a pace when it says so. The creator's own choices always win.
  const [checking, setChecking] = useState(false);
  const [goalProblem, setGoalProblem] = useState<string | null>(null);
  const checkedFor = useRef("");
  const [title, setTitle] = useState("");
  const [titleBy, setTitleBy] = useState<"ai" | "you" | null>(null);
  const [levelBy, setLevelBy] = useState<"ai" | "you" | null>(null);
  const [paceBy, setPaceBy] = useState<"ai" | "you" | null>(null);
  const [naming, setNaming] = useState(false);
  const [namingFailed, setNamingFailed] = useState(false);
  const naming_ = useRef(0);

  const goalRef = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const headings = useRef<(HTMLHeadingElement | null)[]>([]);

  const goalOk = goal.trim().length >= 12;
  // Each box: an address, not one yet, or a page already given above (the
  // server holds the same rule; a repeat is not submitted).
  const pageRows = pages.map((p, i) => {
    const t = p.url.trim();
    const valid = URL_LIKE.test(t);
    const key = valid ? pageKey(t) : null;
    const twice = key !== null && pages.slice(0, i).some((q) => URL_LIKE.test(q.url.trim()) && pageKey(q.url) === key);
    return { ...p, empty: !t, valid, twice };
  });
  const pageCount = pageRows.filter((r) => r.valid && !r.twice).length;
  const repoParsed = repoUrl.trim() ? parseRepoUrl(repoUrl) : null;
  const repoNeedsToken = repoAccess !== null && repoAccess !== "checking" && repoAccess.access === "token";
  // Offered when the host says so, or couldn't say (an unreachable check
  // shouldn't block a private repository).
  const repoAsksToken = repoNeedsToken || (repoAccess !== null && repoAccess !== "checking" && repoAccess.access === "error");
  const repoReady =
    reader?.state === "ready" &&
    repoParsed?.ok === true &&
    repoAccess !== "checking" &&
    (!repoNeedsToken || repoToken.trim().length > 0) &&
    (!repoToken.trim() || repoAck);
  const has = { paste: text.trim().length >= 20, link: pageCount > 0, files: files.length > 0, repo: repoReady };
  const sourceCount = Number(has.paste) + pageCount + files.length + Number(has.repo);

  const addPage = () => {
    if (pages.length >= MAX_PAGES) return;
    const id = pageId.current++;
    focusPage.current = id;
    setPages((list) => [...list, { id, url: "" }]);
  };
  const removePage = (id: number) =>
    setPages((list) => (list.length > 1 ? list.filter((p) => p.id !== id) : [{ id: pageId.current++, url: "" }]));
  useEffect(() => {
    if (focusPage.current === null) return;
    pageInputs.current.get(focusPage.current)?.focus();
    focusPage.current = null;
  }, [pages.length]);
  const materialOk = has.paste || has.link || has.files || has.repo;

  // Ask the host about the repository once the address stops changing.
  const repoAsked = useRef(0);
  useEffect(() => {
    const n = ++repoAsked.current;
    if (!repoParsed?.ok) {
      setRepoAccess(null);
      return;
    }
    setRepoAccess("checking");
    const t = window.setTimeout(() => {
      void checkRepository(repoUrl.trim())
        .catch((): RepoAccess => ({ access: "error", why: "Couldn't check it just now." }))
        .then((got) => {
          if (n === repoAsked.current) setRepoAccess(got);
        });
    }, 700);
    return () => window.clearTimeout(t);
    // repoParsed follows repoUrl.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repoUrl]);

  useEffect(() => {
    if (source !== "repo" || reader?.state === "ready") return;
    let stopped = false;
    const ask = () =>
      void codeReaderStatus()
        .then((r) => !stopped && setReader(r))
        .catch(() => undefined);
    ask();
    const t = window.setInterval(ask, 3_000);
    return () => {
      stopped = true;
      window.clearInterval(t);
    };
  }, [source, reader?.state]);

  // The token is never kept on the page after a submit comes back.
  useEffect(() => {
    setRepoToken("");
  }, [state]);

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
    el.style.height = `${Math.min(el.scrollHeight, 360)}px`;
  }, [goal]);

  /** "Suggest another": the title only; level and pace stay as they are. */
  const suggest = (avoid?: string) => {
    const n = ++naming_.current;
    setNaming(true);
    setNamingFailed(false);
    void reviewGoal(goal.trim(), avoid)
      .catch(() => null)
      .then((v) => {
        if (n !== naming_.current) return;
        setNaming(false);
        if (!v?.usable || !v.title) return setNamingFailed(true);
        setTitle(v.title);
        setTitleBy("ai");
      });
  };

  const show = (to: number) => {
    setStep(to);
    window.setTimeout(() => headings.current[to]?.focus(), 30);
  };

  /** Leave the goal step through the check, unless this goal passed it. */
  const leaveGoal = async (to: number) => {
    const asked = goal.trim();
    if (!goalOk || checking) return;
    if (checkedFor.current === asked) return show(to);
    // Also retires a title suggestion still on its way, so its spinner goes.
    const n = ++naming_.current;
    setNaming(false);
    setChecking(true);
    setGoalProblem(null);
    const v = await reviewGoal(asked).catch(() => null);
    setChecking(false);
    if (n !== naming_.current) return;
    if (v && !v.usable) {
      setGoalProblem(v.message);
      goalRef.current?.focus();
      return;
    }
    // A check that couldn't be made lets the creator on; the server asks again.
    checkedFor.current = asked;
    if (v?.usable) {
      if (v.title && titleBy !== "you") {
        setTitle(v.title);
        setTitleBy("ai");
      }
      if (v.level && levelBy !== "you") {
        setLevel(v.level);
        setLevelBy("ai");
      }
      if (v.pace && paceBy !== "you") {
        setPace(v.pace);
        setPaceBy("ai");
      }
    }
    show(to);
  };

  /** An address that isn't one stops the build and is shown, not dropped. */
  const checkPages = (e: FormEvent<HTMLFormElement>) => {
    const wrong = pageRows.find((r) => !r.empty && !r.valid);
    if (!wrong) return;
    e.preventDefault();
    setSource("link");
    show(1);
    window.setTimeout(() => pageInputs.current.get(wrong.id)?.focus(), 60);
  };

  const go = (to: number) => {
    if (step === 0 && to > 0) void leaveGoal(to);
    else show(to);
  };

  const theme = useMemo(() => courseTheme(settled.trim().toLowerCase() || "new course", [settled]), [settled]);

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

  const sourceError = state.error && /source|material|fetch|url|read|repositor/i.test(state.error);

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

        {/* The browser's own checks are off: they would stop the submit over a
            box on a hidden step and say nothing. A malformed address is
            caught here and shown instead. */}
        <form action={action} className="make-form" noValidate onSubmit={checkPages}>
          <input type="hidden" name="level" value={level} />
          <input type="hidden" name="pace" value={pace} />
          <input type="hidden" name="narrate" value={narrate ? "on" : ""} />
          <input type="hidden" name="webLookup" value={webLookup ? "on" : ""} />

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
                maxLength={GOAL_MAX}
                data-long={goal.length > 220 || undefined}
                autoFocus
                value={goal}
                placeholder="Understand row-level security well enough to lock down our multi-tenant app"
                onChange={(e) => {
                  setGoal(e.target.value);
                  setGoalProblem(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (goalOk) go(1);
                  }
                }}
              />
              <span className="make-count" data-ok={goalOk || undefined}>
                {goalOk
                  ? `${goal.trim().length.toLocaleString()}/${GOAL_MAX.toLocaleString()}`
                  : `${Math.max(0, 12 - goal.trim().length)} more characters`}
              </span>
            </div>

            {goalProblem ? (
              <p className="make-goal-problem" role="alert">
                <WarningCircleIcon size={16} weight="fill" />
                {goalProblem}
              </p>
            ) : null}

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
              <button type="button" className="ui-btn primary lg" disabled={!goalOk || checking} onClick={() => go(1)}>
                {checking ? (
                  <>
                    <span className="make-spinner" aria-hidden="true" /> Checking your goal
                  </>
                ) : (
                  <>
                    Continue <ArrowRightIcon size={16} weight="bold" />
                  </>
                )}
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
                  ["link", "Web pages", `Up to ${MAX_PAGES}, text and figures`, LinkSimpleIcon],
                  ["files", "Files", "PDFs, pictures, text or code", FileTextIcon],
                  ["repo", "Repository", "Code or documents in git", GitBranchIcon],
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
                    ? "Paste as much as you have. Pages it links to are read too."
                    : has.paste
                      ? `${text.trim().split(/\s+/).length.toLocaleString()} words${linkHint(text)}`
                      : "A little more than that, please."}
                </span>
              </div>
            </div>

            <div className="make-panel" hidden={source !== "link"}>
              <div className="ui-field">
                <span className="ui-label" id="make-url-label">
                  Page addresses
                </span>
                <ul className="make-urls" aria-labelledby="make-url-label">
                  {pageRows.map((r, i) => (
                    <li key={r.id}>
                      <input
                        ref={(el) => {
                          if (el) pageInputs.current.set(r.id, el);
                          else pageInputs.current.delete(r.id);
                        }}
                        // A repeat is not sent: one copy is read.
                        name={r.twice ? undefined : "url"}
                        className="ui-input"
                        type="url"
                        aria-label={`Page ${i + 1}`}
                        aria-invalid={r.twice || (!r.empty && !r.valid) || undefined}
                        aria-describedby={r.twice || (!r.empty && !r.valid) ? `make-url-note-${r.id}` : undefined}
                        value={r.url}
                        onChange={(e) => {
                          const url = e.target.value;
                          setPages((list) => list.map((p) => (p.id === r.id ? { ...p, url } : p)));
                        }}
                        onKeyDown={(e) => {
                          // Enter adds the next box rather than submitting the form.
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (i === pages.length - 1 && r.valid) addPage();
                            else pageInputs.current.get(pages[i + 1]?.id ?? -1)?.focus();
                          }
                        }}
                        placeholder={i === 0 ? "https://www.postgresql.org/docs/current/ddl-rowsecurity.html" : "https://"}
                      />
                      {pages.length > 1 || r.url ? (
                        <button
                          type="button"
                          className="ui-icon-btn plain sm"
                          aria-label={`Remove page ${i + 1}`}
                          onClick={() => removePage(r.id)}
                        >
                          <XIcon size={14} />
                        </button>
                      ) : null}
                      {r.twice ? (
                        <span className="make-url-note" id={`make-url-note-${r.id}`}>
                          Already added above. It&apos;s read once.
                        </span>
                      ) : !r.empty && !r.valid ? (
                        <span className="make-url-note" id={`make-url-note-${r.id}`}>
                          Start with https:// and give the whole address.
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <div className="make-urls-foot">
                  <button
                    type="button"
                    className="ui-btn outline sm"
                    onClick={addPage}
                    disabled={pages.length >= MAX_PAGES}
                  >
                    <PlusIcon size={14} weight="bold" /> Add another page
                  </button>
                  <span className="ui-hint">
                    {pages.length >= MAX_PAGES
                      ? `That's ${MAX_PAGES}, the most one course takes.`
                      : `${pageCount} of up to ${MAX_PAGES}. Public pages only; pages that need JavaScript to show text come back empty.`}
                  </span>
                </div>
              </div>
            </div>

            <div className="make-panel" hidden={source !== "files"}>
              <div className="make-drop" data-over={over || undefined}>
                <span className="make-drop-icon">
                  <UploadSimpleIcon size={22} weight="bold" />
                </span>
                <strong>Drop files here</strong>
                <span>PDFs up to 30 MB, pictures up to 8 MB, text or code up to 2 MB. Figures in them are used in the lessons, and pages a markdown file links to are read too.</span>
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

            <div className="make-panel" hidden={source !== "repo"}>
              {reader && reader.state !== "ready" ? (
                <p className="make-repo-note" role="status">
                  <span className="make-spinner" aria-hidden="true" hidden={reader.state !== "downloading"} />
                  <span>
                    {reader.state === "downloading"
                      ? `Getting the code reader ready: downloading the model${reader.percent !== null ? `, ${reader.percent}%` : ""}. This happens once; repository courses can start when it's done.`
                      : reader.state === "unreachable"
                        ? "The code reader isn't running on this server (Ollama). Repository courses need it; the other sources work as usual."
                        : reader.state === "failed"
                          ? `The code reader's download stopped (${reader.why}). It picks up again by itself.`
                          : "Getting the code reader ready..."}
                  </span>
                </p>
              ) : null}
              <div className="ui-field">
                <label className="ui-label" htmlFor="make-repo-url">
                  Repository address
                </label>
                <input
                  id="make-repo-url"
                  name="repoUrl"
                  className="ui-input"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={repoUrl}
                  aria-invalid={repoParsed?.ok === false || undefined}
                  aria-describedby="make-repo-status"
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo"
                />
                <span className="ui-hint" id="make-repo-status" aria-live="polite" data-bad={repoParsed?.ok === false || undefined}>
                  {repoParsed?.ok === false
                    ? repoParsed.why
                    : repoAccess === "checking"
                      ? "Checking whether it needs a token..."
                      : repoAccess?.access === "public"
                        ? `Public: ${repoAccess.name}. No token needed.`
                        : repoAccess?.access === "token"
                          ? `${repoAccess.name} is private, or the address is wrong. Add a read-only token.`
                          : repoAccess?.access === "error"
                            ? repoAccess.why
                            : "GitHub, GitLab, Azure DevOps or any https git address. The latest 50 commits are read."}
                </span>
              </div>

              <div className="make-repo-row">
                <div className="ui-field">
                  <label className="ui-label" htmlFor="make-repo-branch">
                    Branch <span className="ui-faint">Optional</span>
                  </label>
                  <input
                    id="make-repo-branch"
                    name="repoBranch"
                    className="ui-input"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={200}
                    placeholder={
                      repoAccess !== null && repoAccess !== "checking" && repoAccess.access === "public" && repoAccess.defaultBranch
                        ? repoAccess.defaultBranch
                        : "The default branch"
                    }
                  />
                </div>
                <div className="ui-field">
                  <label className="ui-label" htmlFor="make-repo-path">
                    Folder <span className="ui-faint">Optional</span>
                  </label>
                  <input
                    id="make-repo-path"
                    name="repoPath"
                    className="ui-input"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={300}
                    placeholder="services/billing"
                  />
                </div>
              </div>

              {repoAsksToken && (
                <div className="ui-field ui-rise">
                  <label className="ui-label" htmlFor="make-repo-token">
                    Access token {repoNeedsToken ? null : <span className="ui-faint">If it&apos;s private</span>}
                  </label>
                  <input
                    id="make-repo-token"
                    // Only sent when there's one to send.
                    name={repoToken.trim() ? "repoToken" : undefined}
                    className="ui-input"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={repoToken}
                    onChange={(e) => setRepoToken(e.target.value)}
                    placeholder="A read-only token"
                  />
                  <span className="ui-hint">
                    Read-only is enough. It&apos;s used once to copy the repository and
                    never saved; the copy is deleted when the build ends.
                  </span>
                  {repoToken.trim() ? (
                    <label className="make-repo-ack">
                      <input
                        type="checkbox"
                        name="repoAck"
                        checked={repoAck}
                        onChange={(e) => setRepoAck(e.target.checked)}
                      />
                      <span>This code may be analysed with Claude under our licence.</span>
                    </label>
                  ) : null}
                </div>
              )}

              <p className="make-repo-note">
                <ShieldCheckIcon size={15} weight="fill" />
                <span>
                  Building from a private repository sends its code to the Claude API. That&apos;s expected to happen
                  under a Claude Enterprise licence, and it&apos;s your call. Files that look like secrets are left out.
                </span>
              </p>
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

            <div className="make-title">
              <label className="ui-label" htmlFor="make-title">
                Course title
              </label>
              <div className="make-title-row">
                <input
                  id="make-title"
                  name="title"
                  className="ui-input"
                  maxLength={80} /* TITLE_MAX in lib/course/goal-check */
                  value={title}
                  placeholder={naming ? "Suggesting a title..." : "Name your course"}
                  onChange={(e) => {
                    // Typing wins: a suggestion still on its way is dropped.
                    naming_.current++;
                    setNaming(false);
                    setTitle(e.target.value);
                    setTitleBy("you");
                  }}
                />
                <button
                  type="button"
                  className="ui-btn outline"
                  disabled={naming || !goalOk}
                  onClick={() => suggest(title.trim() || undefined)}
                >
                  {naming ? (
                    <span className="make-spinner" aria-hidden="true" />
                  ) : (
                    <ArrowsClockwiseIcon size={16} weight="bold" />
                  )}
                  {title ? "Suggest another" : "Suggest one"}
                </button>
              </div>
              <span className="ui-hint" aria-live="polite">
                {naming
                  ? "Reading your goal for a title."
                  : namingFailed
                    ? "Couldn't suggest one just now. Write your own, or try again."
                    : titleBy === "ai"
                      ? "Suggested from your goal. Change it if you like."
                      : titleBy === "you"
                        ? "Your title. The build keeps it."
                        : "Left empty, one is suggested when you build."}
              </span>
            </div>

            <fieldset className="make-choices">
              <legend>
                Where are you starting from?
                {levelBy === "ai" ? <span className="make-suggested">Suggested from your goal</span> : null}
              </legend>
              <div>
                {LEVELS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    className="make-choice"
                    aria-pressed={level === l.id}
                    onClick={() => {
                      setLevel(l.id);
                      setLevelBy("you");
                    }}
                  >
                    <span className="make-choice-dot" aria-hidden="true" />
                    <strong>{l.title}</strong>
                    <span>{l.sub}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="make-choices">
              <legend>
                How much time do you have?
                {paceBy === "ai" ? <span className="make-suggested">Suggested from your goal</span> : null}
              </legend>
              <div>
                {PACES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="make-choice"
                    aria-pressed={pace === p.id}
                    onClick={() => {
                      setPace(p.id);
                      setPaceBy("you");
                    }}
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

            <button
              type="button"
              role="switch"
              aria-checked={webLookup}
              className="make-audio"
              onClick={() => setWebLookup((v) => !v)}
            >
              <span className="make-audio-icon" aria-hidden="true">
                <GlobeIcon size={20} weight="fill" />
              </span>
              <span className="make-audio-text">
                <strong>Fill gaps from official docs</strong>
                <span>
                  When the review finds something a lesson needs that your sources don&apos;t cover, it may read the
                  official documentation online. Each page it uses is added to your sources.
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
                {pending ? "Reading your sources" : "Build this course"}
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
            <strong className="make-card-title" data-empty={!title.trim() || undefined}>
              {title.trim() || (naming || checking ? "Naming your course..." : "Your course")}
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
              <li>{has.repo ? "Your sources get read, and the repository copied" : "Your sources get read"}</li>
              <li>Lessons get planned around your goal</li>
              <li>Lessons, exercises and diagrams get written</li>
              <li>
                A second AI checks each lesson against your sources
                {webLookup ? ", and official docs online for any gap" : ""}
              </li>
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

/** Roughly what the server will follow: the count shown, not a promise. */
function linkHint(text: string): string {
  const n = new Set(text.match(/https?:\/\/[^\s<>()"'`\]]+/g) ?? []).size;
  if (!n) return "";
  return n === 1 ? ", 1 linked page to read" : `, ${Math.min(n, 20)} linked pages to read`;
}
