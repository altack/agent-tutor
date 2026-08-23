import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { NewCourseForm } from "@/components/new-course-form";

/**
 * Creator's courses.
 *
 * Note the path: `/studio`, not `/courses`. The blueprint's Appendix A puts
 * `(creator)/courses/page.tsx` and `(marketing)/courses/page.tsx` in the same
 * tree — route groups add no path segment, so both resolve to `/courses` and
 * the build fails on a duplicate route. The creator surface moves.
 */
export const dynamic = "force-dynamic";

export default async function StudioPage() {
  const user = await requireUser();
  const rows = await db.query.courses.findMany({
    where: eq(courses.creatorId, user.id),
    orderBy: desc(courses.updatedAt),
  });

  return (
    <>
      <div className="eyebrow">Studio</div>
      <h1 style={{ marginTop: 6 }}>Your courses</h1>
      <p className="lead" style={{ maxWidth: 620, marginBottom: 32 }}>
        You don&apos;t write the course. Bring the source material — docs, notes,
        a spec, a transcript — and the builder turns it into a curriculum an
        agent can teach.
      </p>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="stack">
          {rows.length === 0 ? (
            <div className="empty">
              <strong>No courses yet</strong>
              <span className="small">Create one to get started.</span>
            </div>
          ) : (
            rows.map((c) => (
              <Link key={c.id} href={`/studio/${c.id}/build`} className="card">
                <div
                  className="row"
                  style={{ justifyContent: "space-between", marginBottom: 6 }}
                >
                  <h3 style={{ margin: 0 }}>{c.name}</h3>
                  <span className={c.published ? "tag tag-ok" : "tag"}>
                    {c.published ? "published" : "draft"}
                  </span>
                </div>
                <p className="small muted" style={{ marginBottom: 12 }}>
                  {c.description}
                </p>
                <div className="row-wrap">
                  <span className="tag">v{c.currentVersion ?? "—"}</span>
                  <span className="tag">{c.totalLessons} lessons</span>
                  <span className="tag">{c.difficulty}</span>
                </div>
              </Link>
            ))
          )}
        </div>

        <NewCourseForm />
      </div>
    </>
  );
}
