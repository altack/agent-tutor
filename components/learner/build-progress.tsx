"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRightIcon,
  BellIcon,
  CaretDownIcon,
  CheckIcon,
  FileTextIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { latestBuild } from "@/app/actions/studio";
import { enroll } from "@/app/actions/enrollment";
import { headlineFor, parseBuildLog } from "@/lib/course/build-log";
import { plural } from "@/lib/format";

export interface BuildJobView {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed";
  version: string | null;
  log: string | null;
  createdAt: string;
}

export interface BuildProgressProps {
  courseId: string;
  courseSlug: string;
  courseName: string;
  sourceTitles: string[];
  initialJob: BuildJobView | null;
  /** Studio shows the raw log and the technical detail; the learner view does not. */
  variant?: "learner" | "studio";
}

/**
 * The composition experience.
 *
 * Sources drift inward and resolve into a curriculum while the builder is
 * actually reading them. Every number on screen came out of the build log, so
 * the animation is decoration over real state rather than a substitute for it.
 * When the builder cannot say how far along it is, the UI says that instead of
 * inventing a percentage.
 */
export function BuildProgress({
  courseId,
  courseSlug,
  courseName,
  sourceTitles,
  initialJob,
  variant = "learner",
}: BuildProgressProps) {
  const [job, setJob] = useState<BuildJobView | null>(initialJob);
  const [showLog, setShowLog] = useState(false);
  const router = useRouter();

  const status = job?.status ?? "queued";
  const live = status === "queued" || status === "running";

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
        if (next.status === "succeeded" || next.status === "failed") {
          // The course row changed underneath us; pull the server tree again so
          // the surrounding page agrees with this panel.
          router.refresh();
        }
      } catch {
        /* transient, the next tick tries again */
      }
    };

    const id = setInterval(tick, 2_000);
    void tick();
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [live, courseId, router]);

  const progress = useMemo(() => parseBuildLog(job?.log ?? null, status), [job?.log, status]);
  const headline = headlineFor(progress, status);

  if (status === "succeeded") {
    return (
      <ReadyPanel
        courseId={courseId}
        courseSlug={courseSlug}
        name={progress.planName ?? courseName}
        lessons={progress.lessons}
        phases={progress.phases}
        version={progress.version ?? job?.version ?? null}
        detail={progress.stages.find((s) => s.id === "ready")?.detail ?? null}
      />
    );
  }

  return (
    <div className="stack-6">
      {status === "failed" ? (
        <div className="notice notice-danger" role="alert">
          <WarningCircleIcon size={18} />
          <span>
            <strong>The build stopped.</strong>{" "}
            {progress.failure ?? "The builder did not say why."}
          </span>
        </div>
      ) : (
        <ComposeStage headline={headline} sources={sourceTitles} status={status} />
      )}

      <div className="stack-4">
        <div className="steps">
          {progress.stages.map((s) => (
            <div className="step" key={s.id} data-state={s.state}>
              <span className="step-mark" aria-hidden="true">
                <CheckIcon size={11} weight="bold" />
              </span>
              <span>
                {s.title}
                {s.detail && <span className="step-detail">{s.detail}</span>}
              </span>
              <span className="step-count">
                {s.count ? `${s.count.done}/${s.count.total}` : ""}
              </span>
            </div>
          ))}
        </div>

        <p className="sr-only" aria-live="polite">
          {headline}
        </p>
      </div>

      {progress.written.length > 0 && (
        <div className="stack-3">
          <h2 className="title-m">Written so far</h2>
          <div className="written-list">
            {progress.written.map((t, i) => (
              <div className="written" key={`${i}-${t}`} style={{ ["--i" as string]: i % 8 }}>
                <span className="written-n">{String(i + 1).padStart(2, "0")}</span>
                <span>{t}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {live && (
        <div className="notice">
          <BellIcon size={16} />
          <span>
            <strong>You can close this.</strong> The build runs on the server and
            keeps going. It will be waiting in your notifications when it is
            done, usually in two to four minutes.
          </span>
        </div>
      )}

      {variant === "studio" && job?.log && (
        <div className="stack-2">
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            style={{ justifySelf: "start" }}
            aria-expanded={showLog}
            onClick={() => setShowLog((s) => !s)}
          >
            <CaretDownIcon
              size={13}
              style={{ transform: showLog ? "rotate(0deg)" : "rotate(-90deg)" }}
            />
            Build log
          </button>
          {showLog && (
            // The builder writes an em dash in one line; normalised on display
            // so the page keeps one dash convention throughout.
            <pre className="buildlog" aria-live="polite">
              {job.log.replace(/[–—]/g, "-")}
            </pre>
          )}
        </div>
      )}

      {status === "queued" && (
        <p className="small faint">
          Nothing moving? The builder is a separate process. In development it
          needs <code>pnpm builder:work</code> running alongside the app.
        </p>
      )}
    </div>
  );
}

/* -- The stage ----------------------------------------------------------- */

function ComposeStage({
  headline,
  sources,
  status,
}: {
  headline: string;
  sources: string[];
  status: string;
}) {
  // Positions are derived from the index so the server and the client agree.
  // Anything random here would reshuffle on hydration.
  const motes = sources.slice(0, 7).map((title, i, all) => {
    const angle = (i / Math.max(all.length, 1)) * Math.PI * 2 - Math.PI / 2;
    return {
      title,
      x: `${Math.round(Math.cos(angle) * 190)}px`,
      y: `${Math.round(Math.sin(angle) * 96)}px`,
      delay: `${(i * 0.7).toFixed(2)}s`,
      dur: `${(8 + (i % 3) * 1.4).toFixed(1)}s`,
    };
  });

  return (
    <div className="compose-stage">
      {motes.map((m, i) => (
        <span
          className="mote"
          key={`${i}-${m.title}`}
          aria-hidden="true"
          style={
            {
              "--x0": m.x,
              "--y0": m.y,
              "--delay": m.delay,
              "--dur": m.dur,
            } as React.CSSProperties
          }
        >
          <FileTextIcon size={13} />
          <span className="truncate">{m.title}</span>
        </span>
      ))}

      <div className="compose-core">
        <span className={`status ${status === "queued" ? "status-idle" : "status-live"}`}>
          {status === "queued" ? "Queued" : "Building"}
        </span>
        <p className="compose-headline">{headline}</p>
        <p className="small dim" style={{ maxWidth: "40ch" }}>
          {sources.length > 0
            ? `Working from ${plural(sources.length, "source")} you provided. Nothing outside them reaches the lessons.`
            : "Waiting on the builder to pick this up."}
        </p>
      </div>
    </div>
  );
}

/* -- Ready --------------------------------------------------------------- */

function ReadyPanel({
  courseId,
  courseSlug,
  name,
  lessons,
  phases,
  version,
  detail,
}: {
  courseId: string;
  courseSlug: string;
  name: string;
  lessons: number | null;
  phases: number | null;
  version: string | null;
  detail: string | null;
}) {
  return (
    <div className="stack-6">
      <div className="stack-4">
        <span className="status status-live">Ready</span>
        <h2 className="display-m" style={{ maxWidth: "18ch" }}>
          {name}
        </h2>
        <div className="meta">
          {lessons ? <span>{plural(lessons, "lesson")}</span> : null}
          {phases ? <span>{plural(phases, "phase")}</span> : null}
          {version ? <span className="mono">v{version}</span> : null}
        </div>
        {detail && <p className="small faint">{detail}</p>}
      </div>

      <div className="cluster">
        {/* Enrolling is idempotent and redirects into the session, so this is
            safe whether or not the owner already has a seat. */}
        <form action={enroll.bind(null, courseId)}>
          <button type="submit" className="btn btn-primary btn-lg">
            Start learning
            <ArrowRightIcon size={17} weight="bold" />
          </button>
        </form>
        <Link href={`/courses/${courseSlug}`} className="btn btn-lg">
          See the curriculum
        </Link>
      </div>

      <div className="notice">
        <CheckIcon size={16} />
        <span>
          This version is frozen. Rebuilding later creates a new one, and any
          session already running stays on the version it started with.
        </span>
      </div>

      <p className="small faint">
        It is listed in the catalogue now.{" "}
        <Link href={`/studio/${courseId}/publish`} style={{ color: "var(--accent)" }}>
          Manage who can see it
        </Link>
        .
      </p>
    </div>
  );
}
