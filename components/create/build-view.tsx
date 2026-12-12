"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRightIcon,
  BellSimpleIcon,
  BookOpenTextIcon,
  CaretDownIcon,
  CheckIcon,
  FileTextIcon,
  HeadphonesIcon,
  LockSimpleIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import { latestBuild } from "@/app/actions/owner";
import { enroll } from "@/app/actions/enrollment";
import { headlineFor, parseBuildLog, type BuildStatus, type ReviewStanding } from "@/lib/course/build-log";
import { plural } from "@/lib/format";
import { courseTheme } from "@/lib/ui/course-theme";
import { CourseArt } from "@/components/ui/course-art";
import { CourseGlyph } from "@/components/ui/glyph";
import { AudioPanel } from "@/components/course/audio-panel";
import type { CourseAudio } from "@/lib/course/audio-jobs";

export interface BuildJobView {
  id: string;
  status: BuildStatus;
  version: string | null;
  log: string | null;
  /** The creator asked for audio: chapters get queued once this publishes. */
  narrate: boolean;
  createdAt: string;
}

export interface BuildViewProps {
  courseId: string;
  courseSlug: string;
  courseName: string;
  courseTags: string[];
  sourceTitles: string[];
  initialJob: BuildJobView;
  /** The course's current version and its audio, once there is one. */
  currentVersion: string | null;
  audio: CourseAudio | null;
  /** Once it is built: its review as it stands now, lessons reviewed again included. */
  review?: ReviewStanding | null;
}

/**
 * A course being written.
 *
 * Every number on screen came out of the build log; the motion is decoration
 * over real state, not a substitute for it. When the builder cannot say how
 * far along it is, the page says that instead of inventing a percentage.
 */
export function BuildView({
  courseId,
  courseSlug,
  courseName,
  courseTags,
  sourceTitles,
  initialJob,
  currentVersion,
  audio,
  review,
}: BuildViewProps) {
  const [job, setJob] = useState<BuildJobView>(initialJob);
  const [showLog, setShowLog] = useState(false);
  const router = useRouter();

  const status = job.status;
  const live = status === "fetching" || status === "queued" || status === "running";

  // Polling, not streaming: the build runs for minutes in another process,
  // there is no connection to hold open, and closing the tab must not cancel
  // anything. Polling stops the moment the job leaves a running state.
  useEffect(() => {
    if (!live) return;
    let stopped = false;
    const tick = async () => {
      try {
        const next = await latestBuild(courseId);
        if (stopped || !next) return;
        setJob(next as BuildJobView);
        if (next.status === "succeeded" || next.status === "failed") router.refresh();
      } catch {
        /* transient; the next tick tries again */
      }
    };
    const id = setInterval(tick, 2_000);
    void tick();
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [live, courseId, router]);

  const progress = useMemo(() => parseBuildLog(job.log, status, { review }), [job.log, status, review]);
  const headline = headlineFor(progress, status);
  const theme = courseTheme(courseId, [courseName, ...courseTags]);
  const name = progress.planName ?? courseName;
  const ready = status === "succeeded";
  const failed = status === "failed";

  return (
    <div className={`bld tone-${theme.tone}`} data-status={status}>
      <section className="bld-hero">
        <CourseArt shape={theme.shape} className="bld-art a" />
        <CourseArt shape={theme.shape === "burst" ? "petals" : "burst"} className="bld-art b" />
        <div className="bld-hero-top">
          <CourseGlyph glyph={theme.glyph} size="lg" />
          <span className={`ui-badge lg ${ready ? "ok" : failed ? "bad" : ""}`}>
            {!ready && !failed && <span className="bld-pulse" aria-hidden="true" />}
            {ready ? "Ready" : failed ? "Stopped" : status === "fetching" ? "Copying" : status === "queued" ? "Queued" : "Writing"}
          </span>
        </div>
        <h1 className="bld-title">{name}</h1>
        <p className="bld-headline" aria-live="polite">
          {ready
            ? [progress.lessons && plural(progress.lessons, "lesson"), progress.phases && plural(progress.phases, "phase")]
                .filter(Boolean)
                .join(" in ") || "Written and frozen."
            : failed
              ? "The build stopped early."
              : headline}
        </p>
        {ready && (
          <div className="bld-cta ui-rise">
            {/* Enrolling is idempotent and redirects into the session. */}
            <form action={enroll.bind(null, courseId)}>
              <button type="submit" className="ui-btn primary lg">
                Start learning <ArrowRightIcon size={16} weight="bold" />
              </button>
            </form>
            <Link href={`/courses/${courseSlug}`} className="ui-btn outline lg">
              <BookOpenTextIcon size={16} /> See the lessons
            </Link>
          </div>
        )}
      </section>

      {ready && audio && currentVersion ? (
        <AudioPanel courseId={courseId} version={currentVersion} initial={audio} />
      ) : null}

      {failed && (
        <p className="bld-alert" role="alert">
          <WarningCircleIcon size={17} weight="fill" />
          <span>
            <strong>{progress.failure ?? "No reason given."}</strong> Try again from Create, with the same sources
            or different ones. <Link href="/create">Go to Create</Link>
          </span>
        </p>
      )}

      <div className="bld-grid">
        <section className="bld-card" aria-labelledby="bld-h-stages">
          <h2 id="bld-h-stages" className="bld-card-title">
            Progress
          </h2>
          <ol className="bld-stages">
            {progress.stages.map((s) => (
              <li key={s.id} data-state={s.state}>
                <span className="bld-mark" aria-hidden="true">
                  {s.state === "failed" ? <XIcon size={11} weight="bold" /> : <CheckIcon size={11} weight="bold" />}
                </span>
                <span className="bld-stage-text">
                  <strong>{s.title}</strong>
                  {s.detail && <span>{s.detail}</span>}
                  {s.count && s.count.total > 0 && (
                    <span className="bld-count">
                      <span
                        className="ui-progress"
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={s.count.total}
                        aria-valuenow={s.count.done}
                        style={{ "--value": `${Math.round((s.count.done / s.count.total) * 100)}%` } as React.CSSProperties}
                      >
                        <span />
                      </span>
                      <span>
                        {s.count.done}/{s.count.total}
                      </span>
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </section>

        <section className="bld-card" aria-labelledby="bld-h-written">
          <h2 id="bld-h-written" className="bld-card-title">
            {ready ? "Lessons" : "Written so far"}
            {progress.written.length > 0 && <span className="bld-n">{progress.written.length}</span>}
          </h2>
          {progress.written.length > 0 ? (
            <ol className="bld-written">
              {progress.written.map((t, i) => (
                <li key={`${i}-${t}`}>
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  {t}
                </li>
              ))}
            </ol>
          ) : (
            <div className="bld-empty">
              <span className="bld-empty-lines" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <p>Lessons show up here as they&apos;re written.</p>
            </div>
          )}
        </section>

        <section className="bld-card bld-sources" aria-labelledby="bld-h-sources">
          <h2 id="bld-h-sources" className="bld-card-title">
            Teaching from
            <span className="bld-n">{sourceTitles.length}</span>
          </h2>
          <ul>
            {sourceTitles.map((t, i) => (
              <li key={`${i}-${t}`}>
                <FileTextIcon size={15} />
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <p className="bld-note">
            <LockSimpleIcon size={13} weight="fill" />
            The lessons use these and nothing else.
          </p>
        </section>
      </div>

      {live && (
        <p className="bld-close">
          <BellSimpleIcon size={16} weight="fill" />
          <span>
            <strong>You can close this.</strong> The build keeps going and shows up in Updates when it&apos;s done,
            usually in two to four minutes.
          </span>
        </p>
      )}

      {live && job.narrate && (
        <p className="bld-close">
          <HeadphonesIcon size={16} weight="fill" />
          <span>
            <strong>Audio comes after.</strong> Once the lessons are ready, each chapter gets a voice in the
            background, one at a time. You can start learning before it&apos;s done.
          </span>
        </p>
      )}

      {ready && (
        <p className="bld-close">
          <CheckIcon size={16} weight="bold" />
          <span>
            This version is frozen{progress.version ? ` as v${progress.version}` : ""}. A rebuild makes a new one;
            anyone mid-course moves to it on their next visit, with their progress and a note on what changed.
            You can unpublish it from{" "}
            <Link href={`/courses/${courseSlug}`}>its page</Link> any time.
          </span>
        </p>
      )}

      {status === "queued" && (
        <p className="bld-dev">
          Nothing moving? The builder runs as its own process. In development, start <code>pnpm builder:work</code>{" "}
          next to the app.
        </p>
      )}

      {job.log && (
        <div className="bld-log">
          <button type="button" className="ui-btn ghost sm" aria-expanded={showLog} onClick={() => setShowLog((v) => !v)}>
            <CaretDownIcon size={13} style={{ transform: showLog ? "none" : "rotate(-90deg)" }} />
            Build log
          </button>
          {showLog && <pre>{job.log.replace(/[–—]/g, "-")}</pre>}
        </div>
      )}
    </div>
  );
}
