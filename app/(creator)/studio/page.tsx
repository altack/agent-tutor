import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses, courseSnapshots } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";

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

  const versions = rows.length
    ? await db.query.courseSnapshots.findMany({
        orderBy: desc(courseSnapshots.createdAt),
        limit: 100,
      })
    : [];

  return (
    <>
      <h1>Your courses</h1>
      <p className="muted">
        Bring your sources — Claude builds the course. Publishing writes a new
        immutable snapshot and flips the pointer; sessions already running stay
        on the version they started with.
      </p>

      {rows.length === 0 ? (
        <div className="notice" style={{ marginTop: 20 }}>
          No courses yet. Phase 0 seeds one from the <code>learn-signal-store</code>{" "}
          repo: <code>pnpm seed:course</code>, then <code>pnpm seed:db</code>.
        </div>
      ) : (
        <div className="grid" style={{ marginTop: 20 }}>
          {rows.map((c) => {
            const mine = versions.filter((v) => v.courseId === c.id);
            return (
              <div key={c.id} className="card">
                <h3 style={{ margin: "0 0 4px" }}>{c.name}</h3>
                <p className="muted small" style={{ margin: "0 0 10px" }}>
                  {c.published ? "published" : "draft"} · v
                  {c.currentVersion ?? "—"} · {mine.length} snapshot
                  {mine.length === 1 ? "" : "s"}
                </p>
                <Link href={`/studio/${c.id}/build`} className="button small">
                  Build
                </Link>{" "}
                <Link href={`/studio/${c.id}/analytics`} className="button small">
                  Analytics
                </Link>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
