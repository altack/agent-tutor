import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses } from "@/lib/db/schema";

// The marketplace half is ordinary Next: a server component reading Postgres.
//
// Dynamic rather than revalidated, because the shared layout reads the session
// cookie. Caching this properly means splitting the signed-in chrome out of the
// cached shell — worth doing when browse traffic justifies it, not before.
export const dynamic = "force-dynamic";

export default async function CoursesPage() {
  const rows = await db.query.courses.findMany({
    where: eq(courses.published, true),
    orderBy: desc(courses.publishedAt),
    limit: 60,
  });

  return (
    <>
      <div className="eyebrow">Marketplace</div>
      <h1 style={{ marginTop: 6 }}>Courses</h1>
      <p className="lead" style={{ maxWidth: 560, marginBottom: 34 }}>
        Every one of these was built by an agent from source material, and is
        taught by one that adapts to you.
      </p>

      {rows.length === 0 ? (
        <div className="empty">
          <strong>Nothing published yet</strong>
          <span className="small">
            Build one in the <Link href="/studio">Studio</Link>, or run{" "}
            <code>pnpm seed:course</code> for the NgRx SignalStore seed.
          </span>
        </div>
      ) : (
        <div className="grid">
          {rows.map((c) => (
            <Link key={c.id} href={`/courses/${c.slug}`} className="card">
              <h3 style={{ marginBottom: 6 }}>{c.name}</h3>
              <p className="small muted" style={{ marginBottom: 14 }}>
                {c.description}
              </p>
              <div className="row-wrap">
                <span className="tag">{c.difficulty}</span>
                <span className="tag">{c.totalLessons} lessons</span>
                {c.estimatedHours ? (
                  <span className="tag">~{c.estimatedHours}h</span>
                ) : null}
                <span className={c.price === 0 ? "tag tag-ok" : "tag tag-accent"}>
                  {c.price === 0 ? "Free" : `$${(c.price / 100).toFixed(0)}`}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
