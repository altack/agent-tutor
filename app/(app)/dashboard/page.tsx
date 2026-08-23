import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses, enrollments, progress } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const learner = await requireUser();

  const rows = await db
    .select({ course: courses, progress })
    .from(enrollments)
    .innerJoin(courses, eq(courses.id, enrollments.courseId))
    .leftJoin(
      progress,
      and(
        eq(progress.courseId, enrollments.courseId),
        eq(progress.learnerId, learner.id),
      ),
    )
    .where(
      and(eq(enrollments.learnerId, learner.id), eq(enrollments.status, "active")),
    );

  const totalDone = rows.reduce(
    (n, r) => n + (r.progress?.completedLessons.length ?? 0),
    0,
  );

  return (
    <main className="wrap">
      <div className="eyebrow">Your learning</div>
      <h1 style={{ marginTop: 6 }}>
        {rows.length === 0
          ? "Nothing in progress"
          : `${rows.length} course${rows.length === 1 ? "" : "s"} in progress`}
      </h1>
      {totalDone > 0 && (
        <p className="lead" style={{ marginBottom: 32 }}>
          {totalDone} lesson{totalDone === 1 ? "" : "s"} completed so far.
        </p>
      )}

      {rows.length === 0 ? (
        <div className="empty">
          <strong>You are not enrolled in anything yet</strong>
          <span className="small">
            <Link href="/courses">Browse courses</Link> to get started.
          </span>
        </div>
      ) : (
        <div className="grid">
          {rows.map(({ course, progress: p }) => {
            const done = p?.completedLessons.length ?? 0;
            const pct = course.totalLessons
              ? Math.round((done / course.totalLessons) * 100)
              : 0;
            return (
              <Link key={course.id} href={`/learn/${course.id}`} className="card">
                <h3 style={{ marginBottom: 4 }}>{course.name}</h3>
                <p className="xs faint" style={{ marginBottom: 14 }}>
                  Lesson {p?.currentLesson ?? 1} of {course.totalLessons}
                  {p?.runningExample ? ` · ${p.runningExample}` : ""}
                </p>
                <div className="bar" style={{ marginBottom: 8 }}>
                  <span style={{ width: `${pct}%` }} />
                </div>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="xs muted">{pct}% complete</span>
                  <span className="xs" style={{ color: "var(--accent-hot)" }}>
                    Continue →
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
