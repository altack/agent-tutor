"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EyeSlashIcon, RocketLaunchIcon } from "@phosphor-icons/react/dist/ssr";
import { setPublished } from "@/app/actions/owner";

/**
 * The owner's one publishing control, on the course page itself.
 *
 * Unpublishing asks once and says what it does not do (delete anything, or
 * drop anyone mid-course), because fear of that is what stops people trying.
 */
export function PublishToggle({
  courseId,
  published,
  canPublish,
}: {
  courseId: string;
  published: boolean;
  canPublish: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = (next: boolean) => {
    setError(null);
    start(async () => {
      try {
        await setPublished(courseId, next);
        setConfirming(false);
        router.refresh();
      } catch {
        setError(next ? "Couldn't publish. Try again." : "Couldn't unpublish. Try again.");
      }
    });
  };

  if (!published) {
    return (
      <span className="cp-pub">
        <button
          type="button"
          className="ui-btn primary sm"
          disabled={!canPublish || pending}
          title={canPublish ? undefined : "Build it first"}
          onClick={() => run(true)}
        >
          <RocketLaunchIcon size={14} /> {pending ? "Publishing" : "Publish"}
        </button>
        {error ? <span className="cp-pub-err" role="alert">{error}</span> : null}
      </span>
    );
  }

  if (!confirming) {
    return (
      <button type="button" className="ui-btn ghost sm" onClick={() => setConfirming(true)}>
        <EyeSlashIcon size={14} /> Unpublish
      </button>
    );
  }

  return (
    <span className="cp-pub" role="group" aria-label="Unpublish this course?">
      <span className="cp-pub-note">Leaves Explore. Nothing is deleted, and learners keep their progress.</span>
      <button type="button" className="ui-btn danger sm" disabled={pending} onClick={() => run(false)}>
        {pending ? "Working" : "Unpublish"}
      </button>
      <button type="button" className="ui-btn ghost sm" onClick={() => setConfirming(false)} autoFocus>
        Keep it
      </button>
      {error ? <span className="cp-pub-err" role="alert">{error}</span> : null}
    </span>
  );
}
