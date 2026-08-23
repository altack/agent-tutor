"use client";

import Link from "next/link";
import { useTransition } from "react";
import { setPublished } from "@/app/actions/studio";

export function PublishToggle({
  courseId,
  published,
  canPublish,
  slug,
}: {
  courseId: string;
  published: boolean;
  canPublish: boolean;
  slug: string;
}) {
  const [pending, start] = useTransition();

  return (
    <div className="row">
      {published && (
        <Link href={`/courses/${slug}`} className="btn btn-sm">
          View listing
        </Link>
      )}
      <button
        className={published ? "btn-sm" : "btn-sm primary"}
        disabled={pending || (!published && !canPublish)}
        title={!canPublish ? "Build the course before publishing it" : undefined}
        onClick={() => start(() => void setPublished(courseId, !published))}
      >
        {pending ? "…" : published ? "Unpublish" : "Publish"}
      </button>
    </div>
  );
}
