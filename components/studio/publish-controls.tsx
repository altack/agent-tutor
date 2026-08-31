"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowSquareOutIcon,
  CheckCircleIcon,
  CopyIcon,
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
      <div className="stack-4">
        {justPublished && (
          <p className="notice notice-accent" role="status">
            <CheckCircleIcon size={18} weight="fill" />
            <span>
              <strong>Published.</strong> It is in the catalogue now and anyone
              can start it.
            </span>
          </p>
        )}

        <div className="cluster">
          <Link href={`/courses/${slug}`} className="btn btn-primary">
            <ArrowSquareOutIcon size={15} />
            View the public page
          </Link>
          <button type="button" className="btn" onClick={copy}>
            <CopyIcon size={15} />
            {copied ? "Link copied" : "Copy link"}
          </button>
        </div>

        <div className="rule" />

        {confirming ? (
          <div className="notice notice-warn">
            <WarningCircleIcon size={16} />
            <span className="stack-3">
              <span>
                <strong>Unpublish this course?</strong> It leaves the catalogue
                and stops accepting new learners. Nothing is deleted, anyone
                partway through keeps their progress, and you can publish it
                again at any time.
              </span>
              <span className="cluster-tight">
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={pending}
                  onClick={() => run(false)}
                >
                  {pending ? "Working" : "Yes, unpublish"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-quiet"
                  onClick={() => setConfirming(false)}
                >
                  Keep it listed
                </button>
              </span>
            </span>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-danger"
            style={{ justifySelf: "start" }}
            onClick={() => setConfirming(true)}
          >
            Unpublish
          </button>
        )}

        {error && (
          <p className="notice notice-danger" role="alert">
            <WarningCircleIcon size={16} />
            <span>{error}</span>
          </p>
        )}

        <DeleteCourse courseId={courseId} slug={slug} />
      </div>
    );
  }

  return (
    <div className="stack-4">
      <button
        type="button"
        className="btn btn-primary btn-lg"
        style={{ justifySelf: "start" }}
        disabled={pending || !canPublish}
        onClick={() => run(true)}
      >
        {pending ? "Publishing" : "Publish to the catalogue"}
      </button>

      {!canPublish && (
        <p className="small faint">
          The course has to be built before there is anything to publish.
        </p>
      )}
      {canPublish && blocking > 0 && (
        <p className="notice notice-warn">
          <WarningCircleIcon size={16} />
          <span>
            {blocking} check{blocking === 1 ? "" : "s"} still failing. You can
            publish anyway, but learners will hit whatever those describe.
          </span>
        </p>
      )}

      {error && (
        <p className="notice notice-danger" role="alert">
          <WarningCircleIcon size={16} />
          <span>{error}</span>
        </p>
      )}

      <DeleteCourse courseId={courseId} slug={slug} />
    </div>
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
function DeleteCourse({ courseId, slug }: { courseId: string; slug: string }) {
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

  if (!open) {
    return (
      <>
        <div className="rule" />
        <button
          type="button"
          className="btn btn-sm btn-quiet"
          style={{ justifySelf: "start" }}
          onClick={() => setOpen(true)}
        >
          <TrashIcon size={15} />
          Delete this course
        </button>
      </>
    );
  }

  return (
    <>
      <div className="rule" />
      <div className="notice notice-danger">
        <WarningCircleIcon size={16} />
        <span className="stack-3">
          <span>
            <strong>Delete this course permanently?</strong> The curriculum,
            every source you added, every enrolled learner&rsquo;s progress and
            submissions, and the whole tutoring history go with it. This cannot
            be undone.
          </span>
          <label className="stack-2 small">
            Type <code>{slug}</code> to confirm.
            <input
              className="input"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={slug}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <span className="cluster-tight">
            <button
              type="button"
              className="btn btn-sm btn-danger"
              disabled={pending || typed !== slug}
              onClick={remove}
            >
              {pending ? "Deleting" : "Delete permanently"}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-quiet"
              onClick={() => {
                setOpen(false);
                setTyped("");
              }}
            >
              Cancel
            </button>
          </span>
          {error && <span role="alert">{error}</span>}
        </span>
      </div>
    </>
  );
}
