"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CaretRightIcon,
  CheckIcon,
  PauseIcon,
  PlayIcon,
  WarningCircleIcon,
  WaveformIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import { cancelAudio, getCourseAudio, queueAllAudio, queueAudio } from "@/app/actions/audio";
import {
  AUDIO_CHANGED,
  minutesLeft,
  type AudioJobView,
  type ChapterAudio,
  type CourseAudio,
  type LessonAudio,
} from "@/lib/course/audio-jobs";

const POLL_MS = 3_000;

const needs = (l: LessonAudio) => l.state === "none" || l.state === "failed";

type Run = (key: string, call: () => Promise<CourseAudio | null>) => void;

/**
 * Audio for a course, for its owner: one row per chapter, a dot per lesson,
 * one action per row. Open a chapter for its lessons.
 *
 * Every state comes from a job row or a file in the published version.
 * Recording runs in the builder, so the page only watches: it polls while
 * something is queued or running and stops when nothing is.
 */
export function AudioPanel({
  courseId,
  version,
  initial,
}: {
  courseId: string;
  version: string;
  initial: CourseAudio;
}) {
  const router = useRouter();
  const [audio, setAudio] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const wasLive = useRef(initial.live);

  useEffect(() => setAudio(initial), [initial]);

  // Poll while anything is queued or running. When the last job ends, the
  // server page refreshes too: the course has a new version with the audio.
  useEffect(() => {
    if (!audio.live) {
      if (wasLive.current) router.refresh();
      wasLive.current = false;
      return;
    }
    wasLive.current = true;
    let stopped = false;
    const id = setInterval(async () => {
      try {
        const next = await getCourseAudio(courseId);
        if (!stopped && next) setAudio(next);
      } catch {
        /* transient; the next tick tries again */
      }
    }, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [audio.live, courseId, router]);

  const run = useCallback<Run>((key, call) => {
    setError(null);
    setBusy(key);
    start(async () => {
      try {
        const next = await call();
        if (next) setAudio(next);
        window.dispatchEvent(new Event(AUDIO_CHANGED));
      } catch {
        setError("That didn't go through. Try again.");
      } finally {
        setBusy(null);
      }
    });
  }, []);

  const missing = audio.chapters.reduce((n, c) => n + c.lessons.filter(needs).length, 0);
  const pct = audio.total ? Math.round((audio.ready / audio.total) * 100) : 0;

  return (
    <section id="audio" className="aud" aria-label="Audio">
      <div className="aud-top">
        <div className="aud-sum">
          <p>
            <b>
              {audio.ready} of {audio.total}
            </b>{" "}
            lessons narrated
          </p>
          <span
            className="ui-progress aud-bar"
            role="progressbar"
            aria-label="Lessons narrated"
            aria-valuemin={0}
            aria-valuemax={audio.total}
            aria-valuenow={audio.ready}
            style={{ "--value": `${pct}%` } as React.CSSProperties}
          >
            <span />
          </span>
        </div>
        {missing > 0 ? (
          <button
            type="button"
            className="ui-btn primary sm"
            disabled={busy !== null}
            onClick={() => run("all", () => queueAllAudio(courseId))}
          >
            <WaveformIcon size={15} weight="bold" /> Narrate all
          </button>
        ) : null}
      </div>

      {audio.live ? (
        <p className="aud-live" role="status">
          <span className="aud-pulse" aria-hidden="true" />
          Recording on the server. You can leave; Updates tells you when it&apos;s done.
        </p>
      ) : null}

      {error ? (
        <p className="aud-error" role="alert">
          <WarningCircleIcon size={15} weight="fill" /> {error}
        </p>
      ) : null}

      <ul className="aud-list">
        {audio.chapters.map((chapter) => (
          <Chapter
            key={chapter.id}
            chapter={chapter}
            open={open[chapter.id] ?? false}
            busy={busy}
            courseId={courseId}
            version={version}
            onToggle={() => setOpen((o) => ({ ...o, [chapter.id]: !o[chapter.id] }))}
            run={run}
          />
        ))}
      </ul>
    </section>
  );
}

function Chapter({
  chapter,
  open,
  busy,
  courseId,
  version,
  onToggle,
  run,
}: {
  chapter: ChapterAudio;
  open: boolean;
  busy: string | null;
  courseId: string;
  version: string;
  onToggle: () => void;
  run: Run;
}) {
  const left = chapter.lessons.filter(needs).length;
  const job = chapter.job;
  const working = chapter.state === "working" && job;
  const key = `c:${chapter.id}`;

  let side: React.ReactNode = null;
  if (working) {
    side = <span className="aud-status live">{progressLabel(job)}</span>;
  } else if (job?.status === "queued") {
    side = (
      <>
        <span className="aud-status">{job.ahead > 0 ? "Waiting" : "Up next"}</span>
        <button
          type="button"
          className="ui-icon-btn plain sm"
          aria-label={`Cancel ${chapter.title}`}
          disabled={busy !== null}
          onClick={() => run(`x:${job.id}`, () => cancelAudio(courseId, job.id))}
        >
          <XIcon size={14} />
        </button>
      </>
    );
  } else if (left > 0) {
    side = (
      <button
        type="button"
        className="ui-btn ghost sm"
        disabled={busy !== null}
        onClick={() => run(key, () => queueAudio({ courseId, phaseId: chapter.id }))}
      >
        {busy === key ? "Queueing" : chapter.state === "failed" ? "Retry" : "Narrate"}
      </button>
    );
  } else if (chapter.state === "ready") {
    side = <CheckIcon size={15} weight="bold" className="aud-done" aria-label="Narrated" />;
  }

  return (
    <li className="aud-ch" data-state={chapter.state}>
      <div className="aud-row">
        <button type="button" className="aud-toggle" aria-expanded={open} onClick={onToggle}>
          <CaretRightIcon size={13} weight="bold" className="aud-caret" />
          <span className="aud-title">{chapter.title}</span>
        </button>
        <Dots lessons={chapter.lessons} />
        <span className="aud-side">{side}</span>
        {working ? (
          <span className="aud-row-bar" style={{ "--value": `${Math.round(job.fraction * 100)}%` } as React.CSSProperties} />
        ) : null}
      </div>

      {open ? (
        <ul className="aud-lessons">
          {chapter.lessons.map((lesson) => (
            <Lesson
              key={lesson.id}
              lesson={lesson}
              busy={busy}
              courseId={courseId}
              version={version}
              chapterId={chapter.id}
              run={run}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** One dot per lesson: narrated, recording, waiting, failed, or not yet. */
function Dots({ lessons }: { lessons: LessonAudio[] }) {
  const ready = lessons.filter((l) => l.state === "ready").length;
  return (
    <span className="aud-dots" role="img" aria-label={`${ready} of ${lessons.length} narrated`}>
      {lessons.map((l) => (
        <i key={l.id} data-s={l.state} />
      ))}
    </span>
  );
}

function progressLabel(job: AudioJobView): string {
  const pct = `${Math.round(job.fraction * 100)}%`;
  switch (job.step) {
    case "scripts":
      return "Writing scripts";
    case "voice":
      return "Starting the voice";
    case "publishing":
      return "Saving";
    case "recording": {
      const left = minutesLeft(job.secondsLeft)?.replace(/^about /, "~").replace(/ left$/, "");
      return [job.current && job.current.of > 1 ? `Lesson ${job.current.index} of ${job.current.of}` : null, pct, left]
        .filter(Boolean)
        .join(" · ");
    }
    default:
      return "Starting";
  }
}

function Lesson({
  lesson,
  busy,
  courseId,
  version,
  chapterId,
  run,
}: {
  lesson: LessonAudio;
  busy: string | null;
  courseId: string;
  version: string;
  chapterId: string;
  run: Run;
}) {
  const key = `l:${lesson.id}`;
  let side: React.ReactNode;
  switch (lesson.state) {
    case "ready":
      side = <Listen src={`/api/narration/${courseId}/${version}/${lesson.id}`} title={lesson.title} />;
      break;
    case "queued":
      side = <span className="aud-status">Waiting</span>;
      break;
    case "working":
      side = (
        <span className="aud-status live">
          {lesson.step === "script"
            ? "Writing script"
            : lesson.step === "waiting"
              ? "Script ready"
              : lesson.step === "done"
                ? "Saving soon"
                : `${lesson.done}/${lesson.of}`}
        </span>
      );
      break;
    default:
      side = (
        <button
          type="button"
          className="ui-btn ghost sm"
          disabled={busy !== null}
          onClick={() => run(key, () => queueAudio({ courseId, phaseId: chapterId, lessonId: lesson.id }))}
        >
          {busy === key ? "Queueing" : lesson.state === "failed" ? "Retry" : "Narrate"}
        </button>
      );
  }

  return (
    <li className="aud-l" data-state={lesson.state}>
      <i className="aud-l-dot" data-s={lesson.state} aria-hidden="true" />
      <span className="aud-l-title">
        <span>{lesson.title}</span>
        {lesson.state === "failed" && lesson.error ? <small>{lesson.error}</small> : null}
      </span>
      <span className="aud-side">{side}</span>
    </li>
  );
}

/** One shared player: starting a lesson stops whichever was playing. */
let playing: HTMLAudioElement | null = null;

function Listen({ src, title }: { src: string; title: string }) {
  const [on, setOn] = useState(false);
  const el = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => el.current?.pause(), []);

  const toggle = () => {
    if (!el.current) {
      el.current = new Audio(src);
      el.current.addEventListener("pause", () => setOn(false));
      el.current.addEventListener("ended", () => setOn(false));
      el.current.addEventListener("play", () => setOn(true));
    }
    if (on) {
      el.current.pause();
      return;
    }
    if (playing && playing !== el.current) playing.pause();
    playing = el.current;
    void el.current.play().catch(() => setOn(false));
  };

  return (
    <button
      type="button"
      className="ui-icon-btn plain sm aud-listen"
      aria-label={on ? `Pause ${title}` : `Listen to ${title}`}
      aria-pressed={on}
      onClick={toggle}
    >
      {on ? <PauseIcon size={13} weight="fill" /> : <PlayIcon size={13} weight="fill" />}
    </button>
  );
}
