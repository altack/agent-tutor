"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowSquareOutIcon,
  CheckIcon,
  CopyIcon,
  RocketLaunchIcon,
  TrashIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { deleteCourse, setPublished } from "@/app/actions/studio";

export interface PublishControlsProps {
  courseId: string;
  slug: string;
  published: boolean;
  canPublish: boolean;
  blocking: number;
}

/**
 * Publish and unpublish.
 *
 * Unpublishing is not destructive and says so, because the fear that it might
 * be is what keeps people from ever trying it. Publishing gets a plain
 * confirmation and useful next steps rather than a celebration; it is a normal
 * thing to do several times.
 */
export function PublishControls({
  courseId,
  slug,
  published,
  canPublish,
  blocking,
}: PublishControlsProps) {
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [justPublished, setJustPublished] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = (next: boolean) => {
    setError(null);
    start(async () => {
      try {
        await setPublished(courseId, next);
        setConfirming(false);
        setJustPublished(next);
      } catch {
        setError(
          next
            ? "Could not publish. Build the course first, then try again."
            : "Could not unpublish. Try again.",
        );
      }
    });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/courses/${slug}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      setError("Your browser would not let us copy. Select the address bar instead.");
    }
  };

  if (published) {
    return (
      <section className="cs-panel cs-live" aria-labelledby="pub-h">
        <div className="cs-live-head">
          <span className="cs-live-dot" aria-hidden="true" />
          <div>
            <h3 id="pub-h">{justPublished ? "Published. It is live." : "Live in Explore"}</h3>
            <p>Anyone can find it and start it. Unpublishing takes it out again and deletes nothing.</p>
          </div>
        </div>

        <div className="cs-live-actions">
          <Link href={`/courses/${slug}`} className="ui-btn primary">
            <ArrowSquareOutIcon size={15} /> View the public page
          </Link>
          <button type="button" className="ui-btn outline" onClick={copy}>
            {copied ? <CheckIcon size={15} weight="bold" /> : <CopyIcon size={15} />}
            {copied ? "Link copied" : "Copy link"}
          </button>
          <span className="cs-grow" />
          {confirming ? null : (
            <button type="button" className="ui-btn ghost" onClick={() => setConfirming(true)}>
              Unpublish
            </button>
          )}
        </div>

        {confirming && (
          <div className="cs-confirm" role="group" aria-labelledby="unpub-h">
            <WarningCircleIcon size={18} weight="fill" />
            <div>
              <b id="unpub-h">Unpublish this course?</b>
              <p>
                It leaves Explore and stops taking new learners. Nothing is deleted, anyone partway through keeps their
                progress, and you can publish again at any time.
              </p>
              <div className="cs-inline">
                <button type="button" className="ui-btn danger sm" disabled={pending} onClick={() => run(false)}>
                  {pending ? "Working" : "Yes, unpublish"}
                </button>
                <button type="button" className="ui-btn ghost sm" onClick={() => setConfirming(false)} autoFocus>
                  Keep it listed
                </button>
              </div>
            </div>
          </div>
        )}

        {error && (
          <p className="cs-error" role="alert">
            <WarningCircleIcon size={16} />
            <span>{error}</span>
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="cs-panel cs-golive" aria-labelledby="pub-h">
      <div>
        <h3 id="pub-h">Put it in Explore</h3>
        <p>
          {canPublish
            ? "It shows up in Explore and anyone can start it. You can take it back out at any time."
            : "Build the course first. Until then there is nothing to publish."}
        </p>
      </div>
      {canPublish && blocking > 0 && (
        <p className="cs-warnbox">
          <WarningCircleIcon size={15} weight="fill" />
          <span>
            {blocking} check{blocking === 1 ? "" : "s"} still failing. You can publish anyway, but learners will hit
            whatever {blocking === 1 ? "it describes" : "they describe"}.
          </span>
        </p>
      )}
      <button type="button" className="ui-btn primary lg" disabled={pending || !canPublish} onClick={() => run(true)}>
        <RocketLaunchIcon size={17} weight="fill" /> {pending ? "Publishing" : "Publish"}
      </button>
      {error && (
        <p className="cs-error" role="alert">
          <WarningCircleIcon size={16} />
          <span>{error}</span>
        </p>
      )}
    </section>
  );
}

/**
 * Delete, as opposed to unpublish.
 *
 * There was no delete at all until now, so the only way to remove a course was
 * SQL against the database — which cleans up the rows and nothing else, and is
 * how courses kept coming back. This is the supported way, and it says plainly
 * what unpublish deliberately does not: everything goes, including other
 * people's progress.
 *
 * Confirmation is by typing the slug rather than clicking twice. Unpublish is
 * reversible and gets a click; this is not and does not.
 */
export function DeleteCourse({ courseId, slug }: { courseId: string; slug: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);

  const remove = () => {
    setError(null);
    start(async () => {
      try {
        await deleteCourse(courseId);
        router.push("/studio");
        router.refresh();
      } catch {
        setError("Could not delete the course. Nothing was removed.");
      }
    });
  };

  return (
    <section className="cs-panel cs-danger" aria-labelledby="del-h">
      <div className="cs-panel-head">
        <h3 id="del-h">Delete the course</h3>
      </div>
      {!open ? (
        <div className="cs-danger-row">
          <p className="cs-panel-note">
            Removes the curriculum, sources, every learner&rsquo;s progress and the tutoring history. Unpublish if you
            only want it out of Explore.
          </p>
          <button type="button" className="ui-btn danger sm" onClick={() => setOpen(true)}>
            <TrashIcon size={15} /> Delete
          </button>
        </div>
      ) : (
        <div className="cs-form">
          <p className="cs-panel-note">
            <strong>This cannot be undone.</strong> The curriculum, every source you added, every enrolled learner&rsquo;s
            progress and submissions, and the whole tutoring history go with it.
          </p>
          <div className="ui-field">
            <label className="ui-label" htmlFor="del-slug">
              Type <code className="cs-code">{slug}</code> to confirm
            </label>
            <input
              id="del-slug"
              className="ui-input"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={slug}
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
          </div>
          <div className="cs-inline">
            <button type="button" className="ui-btn danger" disabled={pending || typed !== slug} onClick={remove}>
              {pending ? "Deleting" : "Delete permanently"}
            </button>
            <button
              type="button"
              className="ui-btn ghost"
              onClick={() => {
                setOpen(false);
                setTyped("");
              }}
            >
              Cancel
            </button>
          </div>
          {error && (
            <p className="cs-error" role="alert">
              <WarningCircleIcon size={16} />
              <span>{error}</span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
