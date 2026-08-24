import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { count, desc, eq } from "drizzle-orm";
import {
  ArrowRightIcon,
  CircleNotchIcon,
  HammerIcon,
  PlusIcon,
} from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { buildJobs, courseSnapshots, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { OverviewEditor } from "@/components/studio/overview-editor";
import { plural, relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const user = await requireUser();
  const course = await ownedCourse(id, user.id).catch(() => null);
  return { title: course ? `${course.name} · Studio` : "Studio" };
}

export default async function OverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const course = await ownedCourse(id, user.id).catch(() => null);
  if (!course) notFound();

  const [[counts], job, snapshots] = await Promise.all([
    db
      .select({ n: count() })
      .from(courseSources)
      .where(eq(courseSources.courseId, id)),
    db.query.buildJobs.findFirst({
      where: eq(buildJobs.courseId, id),
      orderBy: desc(buildJobs.createdAt),
    }),
    db.query.courseSnapshots.findMany({
      where: eq(courseSnapshots.courseId, id),
      orderBy: desc(courseSnapshots.createdAt),
      limit: 6,
    }),
  ]);

  const sourceCount = Number(counts?.n ?? 0);
  const building = job?.status === "queued" || job?.status === "running";

  const next = building
    ? { label: "Watch the build", href: `/build/${id}`, icon: CircleNotchIcon }
    : sourceCount === 0
      ? { label: "Add source material", href: `/studio/${id}/sources`, icon: PlusIcon }
      : !course.currentVersion
        ? { label: "Build the course", href: `/studio/${id}/sources`, icon: HammerIcon }
        : !course.published
          ? { label: "Publish it", href: `/studio/${id}/publish`, icon: ArrowRightIcon }
          : { label: "Review and improve", href: `/studio/${id}/review`, icon: ArrowRightIcon };

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>Overview</h1>
          <p className="studio-head-sub">
            Everything on this page is stored on the course itself, so it can be
            changed at any time without rebuilding.
          </p>
        </div>
        <Link href={next.href} className="btn btn-primary">
          <next.icon size={16} weight="bold" />
          {next.label}
        </Link>
      </header>

      <div className="editor">
        <div className="editor-canvas" style={{ maxWidth: 620 }}>
          <OverviewEditor
            courseId={course.id}
            name={course.name}
            description={course.description}
            difficulty={course.difficulty}
            tags={course.tags}
          />
        </div>

        <aside className="inspector">
          <div className="inspector-group">
            <h3>State</h3>
            <dl className="spec" style={{ borderTop: 0 }}>
              <div className="spec-row" style={{ paddingTop: 0 }}>
                <dt>Sources</dt>
                <dd>{sourceCount}</dd>
              </div>
              <div className="spec-row">
                <dt>Lessons</dt>
                <dd>{course.totalLessons || "-"}</dd>
              </div>
              <div className="spec-row">
                <dt>Phases</dt>
                <dd>{course.totalPhases || "-"}</dd>
              </div>
              <div className="spec-row">
                <dt>Version</dt>
                <dd className="mono">
                  {course.currentVersion ? `v${course.currentVersion}` : "not built"}
                </dd>
              </div>
              <div className="spec-row">
                <dt>Visibility</dt>
                <dd>{course.published ? "Listed" : "Private"}</dd>
              </div>
            </dl>
          </div>

          {job && (
            <div className="inspector-group">
              <h3>Last build</h3>
              <p className="small dim">
                <span
                  className={`status ${
                    job.status === "succeeded"
                      ? "status-live"
                      : job.status === "failed"
                        ? "status-danger"
                        : "status-live"
                  }`}
                >
                  {job.status === "succeeded"
                    ? "Succeeded"
                    : job.status === "failed"
                      ? "Failed"
                      : "Running"}
                </span>
              </p>
              <p className="micro faint">{relativeTime(job.createdAt.toISOString())}</p>
              <Link href={`/build/${id}`} className="btn btn-sm">
                Open the build
              </Link>
            </div>
          )}

          {snapshots.length > 0 && (
            <div className="inspector-group">
              <h3>Versions</h3>
              <p className="micro faint">
                Every build writes a new immutable version. Sessions already
                running stay on the one they started with.
              </p>
              <table className="data-table">
                <tbody>
                  {snapshots.map((s) => (
                    <tr key={s.id}>
                      <td className="mono">v{s.version}</td>
                      <td className="num">{plural(s.lessonCount, "lesson")}</td>
                      <td className="num faint">
                        {relativeTime(s.createdAt.toISOString())}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
