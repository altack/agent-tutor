import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { buildJobs, courses, courseSnapshots, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { BUILDER_LIMITS } from "@/lib/sandbox";
import { SourceManager } from "@/components/source-manager";
import { BuildConsole } from "@/components/build-console";
import { PublishToggle } from "@/components/publish-toggle";

export const dynamic = "force-dynamic";

export default async function BuildPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();

  // Ownership is a query predicate.
  const course = await db.query.courses.findFirst({
    where: and(eq(courses.id, id), eq(courses.creatorId, user.id)),
  });
  if (!course) notFound();

  const [sources, snapshots, job] = await Promise.all([
    db.query.courseSources.findMany({ where: eq(courseSources.courseId, id) }),
    db.query.courseSnapshots.findMany({
      where: eq(courseSnapshots.courseId, id),
      orderBy: desc(courseSnapshots.createdAt),
    }),
    db.query.buildJobs.findFirst({
      where: eq(buildJobs.courseId, id),
      orderBy: desc(buildJobs.createdAt),
    }),
  ]);

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 4 }}>
        <div>
          <div className="eyebrow">
            <Link href="/studio">Studio</Link> · Build
          </div>
          <h1 style={{ marginTop: 8, marginBottom: 4 }}>{course.name}</h1>
        </div>
        <PublishToggle
          courseId={course.id}
          published={course.published}
          canPublish={Boolean(course.currentVersion)}
          slug={course.slug}
        />
      </div>

      <p className="muted" style={{ maxWidth: 640 }}>
        {course.description}
      </p>
      <div className="row-wrap" style={{ margin: "12px 0 28px" }}>
        <span className="tag">
          {course.currentVersion ? `v${course.currentVersion}` : "not built"}
        </span>
        <span className="tag">{course.totalLessons} lessons</span>
        <span className="tag">{course.totalPhases} phases</span>
        <span className="tag">{course.difficulty}</span>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <SourceManager
          courseId={course.id}
          sources={sources.map((s) => ({
            id: s.id,
            title: s.title,
            uri: s.uri,
            type: s.type,
          }))}
        />

        <div className="stack">
          <BuildConsole
            courseId={course.id}
            hasSources={sources.length > 0}
            initialJob={
              job
                ? {
                    id: job.id,
                    status: job.status,
                    version: job.version,
                    log: job.log,
                    createdAt: job.createdAt.toISOString(),
                  }
                : null
            }
          />

          <div className="card">
            <h3>Build sandbox</h3>
            <p className="xs faint" style={{ margin: 0 }}>
              Untrusted creator input meets broad authority here and nowhere
              else, so the builder runs behind a hardware boundary with an egress
              allowlist:{" "}
              {BUILDER_LIMITS.defaultEgress.map((h) => (
                <code key={h} style={{ marginRight: 5 }}>
                  {h}
                </code>
              ))}
              <br />
              {BUILDER_LIMITS.memoryMib} MiB · {BUILDER_LIMITS.cpus} CPU · up to{" "}
              {BUILDER_LIMITS.maxTimeoutMs / 60_000} minutes · one box per
              publish, discarded after.
            </p>
          </div>
        </div>
      </div>

      {snapshots.length > 0 && (
        <>
          <div className="divider" />
          <h2>Published snapshots</h2>
          <p className="small faint" style={{ marginBottom: 16 }}>
            Every build writes a new immutable version. Sessions already running
            stay on the version they started with.
          </p>
          <table className="data">
            <thead>
              <tr>
                <th>Version</th>
                <th>Lessons</th>
                <th>Phases</th>
                <th>Digest</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {snapshots.map((s) => (
                <tr key={s.id}>
                  <td>
                    {s.version}
                    {s.version === course.currentVersion && (
                      <span className="tag tag-accent" style={{ marginLeft: 8 }}>
                        current
                      </span>
                    )}
                  </td>
                  <td>{s.lessonCount}</td>
                  <td>{s.phaseCount}</td>
                  <td className="faint mono xs">
                    {s.manifestDigest?.slice(0, 12) ?? "—"}
                  </td>
                  <td className="faint">
                    {s.createdAt.toISOString().slice(0, 16).replace("T", " ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
