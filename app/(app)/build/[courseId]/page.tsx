import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { ArrowLeftIcon, SlidersHorizontalIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { buildJobs, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { BuildView } from "@/components/create/build-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Building" };

/**
 * Generation status, shared by the create flow and Studio: one honest account
 * of what the builder is doing rather than two views that can drift apart.
 */
export default async function BuildPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  const user = await requireUser();

  const course = await ownedCourse(courseId, user.id).catch(() => null);
  if (!course) notFound();

  const [sources, job] = await Promise.all([
    db.query.courseSources.findMany({ where: eq(courseSources.courseId, courseId) }),
    db.query.buildJobs.findFirst({
      where: eq(buildJobs.courseId, courseId),
      orderBy: desc(buildJobs.createdAt),
    }),
  ]);

  return (
    <div className="pg bld-page">
      <div className="bld-top">
        <Link href="/dashboard" className="make-back">
          <ArrowLeftIcon size={15} /> Home
        </Link>
        <Link href={`/studio/${course.id}`} className="ui-btn ghost sm">
          <SlidersHorizontalIcon size={15} /> Open in Studio
        </Link>
      </div>

      {job ? (
        <BuildView
          courseId={course.id}
          courseSlug={course.slug}
          courseName={course.name}
          courseTags={course.tags}
          sourceTitles={sources.map((s) => s.title ?? "Untitled source")}
          initialJob={{
            id: job.id,
            status: job.status,
            version: job.version,
            log: job.log,
            createdAt: job.createdAt.toISOString(),
          }}
        />
      ) : course.currentVersion ? (
        // Built outside the build queue (seeded or imported), so there is no
        // log to show. Say what exists rather than claim nothing does.
        <div className="ui-empty">
          <p className="ui-empty-title">v{course.currentVersion} is live, with no build log</p>
          <p className="ui-empty-body">
            This version was put in place directly rather than built here, so there is nothing to replay. The next build
            you start from Studio will show up on this page.
          </p>
          <Link href={`/studio/${course.id}/sources#build`} className="ui-btn primary">
            Open in Studio
          </Link>
        </div>
      ) : (
        <div className="ui-empty">
          <p className="ui-empty-title">No build has been requested</p>
          <p className="ui-empty-body">
            This course exists but nothing has been built from it yet. Add source material in Studio, then start a build.
          </p>
          <Link href={`/studio/${course.id}/sources`} className="ui-btn primary">
            Open in Studio
          </Link>
        </div>
      )}
    </div>
  );
}
