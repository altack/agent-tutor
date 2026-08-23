import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses } from "@/lib/db/schema";

// The marketplace half is ordinary Next: a server component reading Postgres.
// It is the boring part, and Next being good at the boring part is most of why
// it is here.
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
      <h1>Courses</h1>
      {rows.length === 0 ? (
        <div className="notice">
          Nothing published yet. Run <code>pnpm seed:course</code> then{" "}
          <code>pnpm seed:db</code> to load the NgRx SignalStore seed course.
        </div>
      ) : (
        <div className="grid" style={{ marginTop: 20 }}>
          {rows.map((c) => (
            <Link key={c.id} href={`/courses/${c.slug}`} className="card">
              <h3 style={{ margin: "0 0 6px" }}>{c.name}</h3>
              <p className="muted small" style={{ margin: "0 0 12px" }}>
                {c.description}
              </p>
              <span className="tag">{c.difficulty}</span>
              <span className="tag">{c.totalLessons} lessons</span>
              <span className="tag">
                {c.price === 0 ? "free" : `$${(c.price / 100).toFixed(0)}`}
              </span>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
