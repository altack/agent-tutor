"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { latestBuild, requestBuild, type StudioState } from "@/app/actions/studio";

type Job = Awaited<ReturnType<typeof latestBuild>>;

const initial: StudioState = { error: null };

const LABEL: Record<string, string> = {
  queued: "Queued — waiting for the builder process",
  running: "Building",
  succeeded: "Published",
  failed: "Failed",
};

/**
 * Build trigger plus live log.
 *
 * A build runs for minutes in another process, so this polls rather than
 * streams: there is no open connection to hold, and a creator who closes the
 * tab must not cancel their own build. Polling stops as soon as the job leaves
 * a running state.
 */
export function BuildConsole({
  courseId,
  initialJob,
  hasSources,
}: {
  courseId: string;
  initialJob: Job;
  hasSources: boolean;
}) {
  const [state, action, pending] = useActionState(requestBuild, initial);
  const [job, setJob] = useState<Job>(initialJob);
  const router = useRouter();
  const logRef = useRef<HTMLPreElement>(null);

  const live = job?.status === "queued" || job?.status === "running";

  useEffect(() => {
    if (!live) return;
    let stop = false;
    const tick = async () => {
      try {
        const next = await latestBuild(courseId);
        if (stop) return;
        setJob(next);
        // A finished build changed the course row — pull the server component
        // tree down again so version and lesson count update with it.
        if (next && next.status !== "queued" && next.status !== "running") {
          router.refresh();
        }
      } catch {
        /* transient — the next tick tries again */
      }
    };
    const id = setInterval(tick, 2_000);
    void tick();
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [live, courseId, router]);

  // Follow the tail while it is still writing.
  useEffect(() => {
    if (live && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [job?.log, live]);

  // A queued job that just got submitted should show immediately.
  useEffect(() => {
    if (state.ok) void latestBuild(courseId).then(setJob).catch(() => {});
  }, [state.ok, courseId]);

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h3 style={{ margin: 0 }}>Build</h3>
        {job && (
          <span
            className={
              job.status === "succeeded"
                ? "tag tag-ok"
                : job.status === "failed"
                  ? "tag"
                  : "tag tag-accent"
            }
          >
            {LABEL[job.status] ?? job.status}
            {job.version ? ` · v${job.version}` : ""}
          </span>
        )}
      </div>

      <form action={action}>
        <input type="hidden" name="courseId" value={courseId} />
        <div className="field">
          <span className="label">Guidance for the builder (optional)</span>
          <textarea
            name="instructions"
            rows={2}
            placeholder="e.g. Assume the reader knows SQL. Keep it under 12 lessons."
          />
        </div>
        <button
          className="primary"
          type="submit"
          disabled={pending || live || !hasSources}
        >
          {live ? "Build in progress…" : pending ? "Queueing…" : "Build course"}
        </button>
        {!hasSources && (
          <span className="xs faint" style={{ marginLeft: 10 }}>
            Add a source first.
          </span>
        )}
      </form>

      {state.error && (
        <div className="notice bad small" style={{ marginTop: 14 }} role="alert">
          {state.error}
        </div>
      )}

      {job?.log && (
        <pre
          ref={logRef}
          style={{ marginTop: 16, maxHeight: 260, fontSize: 12.5 }}
          aria-live="polite"
        >
          {job.log}
        </pre>
      )}

      {job?.status === "queued" && (
        <p className="xs faint" style={{ marginTop: 12, marginBottom: 0 }}>
          Nothing happening? The builder is a separate process — start it with{" "}
          <code>pnpm builder work</code>.
        </p>
      )}
    </div>
  );
}
