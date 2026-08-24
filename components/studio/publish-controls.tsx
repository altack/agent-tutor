"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  ArrowSquareOutIcon,
  CheckCircleIcon,
  CopyIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { setPublished } from "@/app/actions/studio";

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
    </div>
  );
}
