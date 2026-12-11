import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { and, desc, eq } from "drizzle-orm";
import { ArrowLeftIcon, ArrowSquareOutIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { buildJobs, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { BuildView } from "@/components/create/build-view";
import { loadCourseAudio } from "@/lib/course/audio-status";
import { isReviewPage } from "@/lib/course/review-pages";
import { reviewStanding } from "@/lib/course/review-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Building" };

/**
 * Generation status for a course you started in Create: one honest account of
 * what the builder is doing.
 */
export default async function BuildPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  const user = await requireUser();

  const course = await ownedCourse(courseId, user.id).catch(() => null);
  if (!course) notFound();

  const [sources, job] = await Promise.all([
    db.query.courseSources.findMany({ where: eq(courseSources.courseId, courseId) }),
    db.query.buildJobs.findFirst({
      where: and(eq(buildJobs.courseId, courseId), eq(buildJobs.kind, "build")),
      orderBy: desc(buildJobs.createdAt),
    }),
  ]);
  // Once a version exists, its audio: queued by a build that asked for it, or
  // added from here on demand.
  const [audio, review] =
    job?.status === "succeeded"
      ? await Promise.all([
          course.currentVersion ? loadCourseAudio(course.id, course.currentVersion) : null,
          reviewStanding(course.id, job.id),
        ])
      : [null, null];

  return (
    <div className="pg bld-page">
      <div className="bld-top">
        <Link href="/dashboard" className="make-back">
          <ArrowLeftIcon size={15} /> Home
        </Link>
        {course.currentVersion ? (
          <Link href={`/courses/${course.slug}`} className="ui-btn ghost sm">
            <ArrowSquareOutIcon size={15} /> Course page
          </Link>
        ) : null}
      </div>

      {job ? (
        <BuildView
          courseId={course.id}
          courseSlug={course.slug}
          courseName={course.name}
          courseTags={course.tags}
          sourceTitles={sources.map(
            (s) => (s.title ?? "Untitled source") + (isReviewPage(s.uri) ? " (official docs, read by the review)" : ""),
          )}
          initialJob={{
            id: job.id,
            status: job.status,
            version: job.version,
            log: job.log,
            narrate: job.narrate,
            createdAt: job.createdAt.toISOString(),
          }}
          currentVersion={course.currentVersion}
          audio={audio}
          review={review}
        />
      ) : course.currentVersion ? (
        // Built outside the build queue (seeded or imported), so there is no
        // log to show. Say what exists rather than claim nothing does.
        <div className="ui-empty">
          <p className="ui-empty-title">v{course.currentVersion} is live, but has no build log</p>
          <p className="ui-empty-body">
            This version was added directly, not built here, so there&apos;s nothing to replay.
          </p>
          <Link href={`/courses/${course.slug}`} className="ui-btn primary">
            Open the course
          </Link>
        </div>
      ) : (
        <div className="ui-empty">
          <p className="ui-empty-title">Nothing built yet</p>
          <p className="ui-empty-body">Start in Create: say what you want to learn and add your sources.</p>
          <Link href="/create" className="ui-btn primary">
            Go to Create
          </Link>
        </div>
      )}
    </div>
  );
}
