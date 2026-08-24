import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { buildJobs, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { BuildProgress, type BuildJobView } from "@/components/learner/build-progress";
import { Cover } from "@/components/ui/cover";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Building" };

/**
 * Generation status, shared by the learner goal flow and Studio.
 *
 * One screen for one event means the learner and the creator see the same
 * honest account of what the builder is doing, rather than two views that can
 * drift apart.
 */
export default async function BuildPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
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

  const view: BuildJobView | null = job
    ? {
        id: job.id,
        status: job.status,
        version: job.version,
        log: job.log,
        createdAt: job.createdAt.toISOString(),
      }
    : null;

  return (
    <div className="page page-narrow" style={{ paddingBlock: "var(--s6) var(--s9)" }}>
      <div className="row" style={{ marginBottom: "var(--s6)" }}>
        <Link href="/dashboard" className="btn btn-quiet btn-sm">
          <ArrowLeftIcon size={14} />
          Home
        </Link>
        <span className="spacer" />
        <Link href={`/studio/${course.id}`} className="btn btn-quiet btn-sm">
          Open in Studio
        </Link>
      </div>

      <div className="row" style={{ gap: "var(--s4)", marginBottom: "var(--s6)" }}>
        <div style={{ width: 64, flex: "0 0 auto" }}>
          <Cover
            seed={course.slug}
            subject={`${course.name} ${course.description}`}
            shape="square"
          />
        </div>
        <div className="stack-2" style={{ minWidth: 0 }}>
          <h1 className="title-l">{course.name}</h1>
          <p className="small dim clamp-2">{course.description}</p>
        </div>
      </div>

      {view ? (
        <BuildProgress
          courseId={course.id}
          courseSlug={course.slug}
          courseName={course.name}
          sourceTitles={sources.map((s) => s.title ?? "Untitled source")}
          initialJob={view}
        />
      ) : (
        <div className="empty">
          <h2 className="title-m">No build has been requested</h2>
          <p className="small dim" style={{ maxWidth: "50ch" }}>
            This course exists but nothing has been built from it yet. Add source
            material in Studio, then start a build.
          </p>
          <Link href={`/studio/${course.id}/sources`} className="btn btn-primary">
            Open in Studio
          </Link>
        </div>
      )}
    </div>
  );
}
