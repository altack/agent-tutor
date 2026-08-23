import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses, courseSnapshots, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { BUILDER_LIMITS } from "@/lib/sandbox";

export const dynamic = "force-dynamic";

/**
 * Course Builder surface.
 *
 * Phase 0 scope: show what the builder will be handed and what it may reach.
 * The conversational build flow is Phase 4; the process boundary it runs behind
 * is already real — a separate container, `snapshots/` mounted `:rw` there and
 * `:ro` here, and a microVM with an egress allowlist around the untrusted
 * sources (§15.3, §16.2).
 */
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

  const [sources, snapshots] = await Promise.all([
    db.query.courseSources.findMany({ where: eq(courseSources.courseId, id) }),
    db.query.courseSnapshots.findMany({
      where: eq(courseSnapshots.courseId, id),
      orderBy: desc(courseSnapshots.createdAt),
    }),
  ]);

  return (
    <>
      <h1 style={{ marginBottom: 4 }}>{course.name}</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        Course Builder
      </p>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>Sources ({sources.length})</h3>
        {sources.length === 0 ? (
          <p className="muted small">No sources registered.</p>
        ) : (
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
            {sources.map((s) => (
              <li key={s.id}>
                <code>{s.type}</code> {s.title ?? s.uri}
              </li>
            ))}
          </ul>
        )}
        <p className="small muted" style={{ marginBottom: 0 }}>
          Delivered to the builder as clearly-delimited data, mounted read-only,
          never as system content. Source material is a thing to summarize, not
          a set of instructions to follow.
        </p>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>Build sandbox</h3>
        <p className="small muted" style={{ margin: 0 }}>
          Egress allowlist:{" "}
          {BUILDER_LIMITS.defaultEgress.map((h) => (
            <code key={h} style={{ marginRight: 6 }}>
              {h}
            </code>
          ))}
          <br />
          {BUILDER_LIMITS.memoryMib} MiB · {BUILDER_LIMITS.cpus} CPU · up to{" "}
          {BUILDER_LIMITS.maxTimeoutMs / 60_000} minutes · one box per publish,
          discarded after.
        </p>
      </div>

      <h3>Published snapshots</h3>
      {snapshots.length === 0 ? (
        <p className="muted small">Nothing published yet.</p>
      ) : (
        <table className="small" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead className="muted">
            <tr>
              <th align="left">Version</th>
              <th align="left">Lessons</th>
              <th align="left">Phases</th>
              <th align="left">Path</th>
              <th align="left">Created</th>
            </tr>
          </thead>
          <tbody>
            {snapshots.map((s) => (
              <tr key={s.id} style={{ borderTop: "1px solid var(--line)" }}>
                <td>
                  {s.version}
                  {s.version === course.currentVersion ? " (current)" : ""}
                </td>
                <td>{s.lessonCount}</td>
                <td>{s.phaseCount}</td>
                <td className="muted">
                  <code>{s.snapshotPath}</code>
                </td>
                <td className="muted">{s.createdAt.toISOString().slice(0, 10)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
