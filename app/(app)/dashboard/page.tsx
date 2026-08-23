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
      and(
        eq(enrollments.learnerId, learner.id),
        eq(enrollments.status, "active"),
      ),
    );

  return (
    <main className="wrap">
      <h1>Your courses</h1>

      {rows.length === 0 ? (
        <div className="notice">
          You are not enrolled in anything yet.{" "}
          <Link href="/courses">Browse courses</Link>.
        </div>
      ) : (
        <div className="grid" style={{ marginTop: 20 }}>
          {rows.map(({ course, progress: p }) => {
            const done = p?.completedLessons.length ?? 0;
            const pct = course.totalLessons
              ? Math.round((done / course.totalLessons) * 100)
              : 0;
            return (
              <Link key={course.id} href={`/learn/${course.id}`} className="card">
                <h3 style={{ margin: "0 0 6px" }}>{course.name}</h3>
                <p className="muted small" style={{ margin: "0 0 10px" }}>
                  Lesson {p?.currentLesson ?? 1} of {course.totalLessons} · {pct}%
                </p>
                <div className="bar" style={{ height: 6, borderRadius: 999, background: "var(--panel-2)", overflow: "hidden" }}>
                  <span style={{ display: "block", height: "100%", width: `${pct}%`, background: "var(--accent)" }} />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
