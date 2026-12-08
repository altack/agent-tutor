import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { count, desc, eq } from "drizzle-orm";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { buildJobs, courseSnapshots, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { OverviewEditor } from "@/components/studio/overview-editor";
import { nextStep } from "@/components/studio/status";
import { plural, relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const user = await requireUser();
  const course = await ownedCourse(id, user.id).catch(() => null);
  return { title: course ? `${course.name} · Studio` : "Studio" };
}

const JOB: Record<string, { label: string; cls: string }> = {
  succeeded: { label: "Succeeded", cls: "ok" },
  failed: { label: "Failed", cls: "bad" },
  queued: { label: "Queued", cls: "tone-lav" },
  running: { label: "Running", cls: "tone-lav" },
};

export default async function OverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const course = await ownedCourse(id, user.id).catch(() => null);
  if (!course) notFound();

  const [[counts], job, snapshots] = await Promise.all([
    db.select({ n: count() }).from(courseSources).where(eq(courseSources.courseId, id)),
    db.query.buildJobs.findFirst({ where: eq(buildJobs.courseId, id), orderBy: desc(buildJobs.createdAt) }),
    db.query.courseSnapshots.findMany({
      where: eq(courseSnapshots.courseId, id),
      orderBy: desc(courseSnapshots.createdAt),
      limit: 6,
    }),
  ]);

  const sourceCount = Number(counts?.n ?? 0);
  const next = nextStep({
    id,
    sources: sourceCount,
    version: course.currentVersion,
    published: course.published,
    job: job?.status,
  });
  const jobState = job ? (JOB[job.status] ?? { label: job.status, cls: "" }) : null;

  return (
    <OverviewEditor
      courseId={course.id}
      name={course.name}
      description={course.description}
      difficulty={course.difficulty}
      tags={course.tags}
      lessons={course.totalLessons}
      aside={
        <>
          <Link href={next.href} className="cs-next" data-urgent={next.urgent || undefined}>
            <span className="cs-next-icon">
              <next.icon size={17} weight="bold" />
            </span>
            <span>
              <small>Next</small>
              <b>{next.label}</b>
              <span>{next.why}</span>
            </span>
            <ArrowRightIcon size={15} />
          </Link>

          <section className="cs-panel" aria-labelledby="ov-state">
            <div className="cs-panel-head">
              <h3 id="ov-state">At a glance</h3>
            </div>
            <dl className="cs-facts">
              <div>
                <dt>Sources</dt>
                <dd>{sourceCount}</dd>
              </div>
              <div>
                <dt>Lessons</dt>
                <dd>{course.totalLessons || "None yet"}</dd>
              </div>
              <div>
                <dt>Parts</dt>
                <dd>{course.totalPhases || "None yet"}</dd>
              </div>
              <div>
                <dt>Visibility</dt>
                <dd>{course.published ? "Listed in Explore" : "Only you"}</dd>
              </div>
              {job && jobState ? (
                <div>
                  <dt>Last build</dt>
                  <dd>
                    <Link href={`/build/${id}`} className={`ui-badge ${jobState.cls}`}>
                      {jobState.label} · {relativeTime(job.createdAt.toISOString())}
                    </Link>
                  </dd>
                </div>
              ) : null}
            </dl>
          </section>

          {snapshots.length > 0 && (
            <section className="cs-panel" aria-labelledby="ov-versions">
              <div className="cs-panel-head">
                <h3 id="ov-versions">Versions</h3>
                <span>{plural(snapshots.length, "build")}</span>
              </div>
              <p className="cs-panel-note">
                Each build is frozen. Learners stay on the version they started with.
              </p>
              <ul className="cs-versions">
                {snapshots.map((s) => (
                  <li key={s.id}>
                    <b>v{s.version}</b>
                    <span>{plural(s.lessonCount, "lesson")}</span>
                    <span>{relativeTime(s.createdAt.toISOString())}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      }
    />
  );
}
