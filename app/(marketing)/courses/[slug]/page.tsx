import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses, enrollments } from "@/lib/db/schema";
import { getUser } from "@/lib/auth";
import { loadSnapshot } from "@/lib/course/snapshot";
import { enroll } from "@/app/actions/enrollment";

export const dynamic = "force-dynamic";

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const course = await db.query.courses.findFirst({
    where: and(eq(courses.slug, slug), eq(courses.published, true)),
  });
  if (!course) notFound();

  const user = await getUser();
  const enrolled = user
    ? await db.query.enrollments.findFirst({
        where: and(
          eq(enrollments.learnerId, user.id),
          eq(enrollments.courseId, course.id),
          eq(enrollments.status, "active"),
        ),
      })
    : null;

  const snapshot = course.currentVersion
    ? await loadSnapshot(course.id, course.currentVersion).catch(() => null)
    : null;

  const enrollAction = enroll.bind(null, course.id);

  return (
    <>
      <div style={{ maxWidth: 780 }}>
        <div className="eyebrow">{course.difficulty}</div>
        <h1 style={{ marginTop: 8 }}>{course.name}</h1>
        <p className="lead">{course.description}</p>

        <div className="row-wrap" style={{ margin: "20px 0 28px" }}>
          <span className="tag">{course.totalLessons} lessons</span>
          <span className="tag">{course.totalPhases} phases</span>
          {course.estimatedHours ? (
            <span className="tag">~{course.estimatedHours}h</span>
          ) : null}
          <span className="tag">v{course.currentVersion ?? "—"}</span>
          {(course.tags ?? []).slice(0, 4).map((t) => (
            <span className="tag" key={t}>
              {t}
            </span>
          ))}
        </div>

        {!user ? (
          <Link href="/login" className="btn btn-lg btn-primary">
            Sign in to start
          </Link>
        ) : enrolled ? (
          <Link href={`/learn/${course.id}`} className="btn btn-lg btn-primary">
            Continue learning →
          </Link>
        ) : (
          <form action={enrollAction}>
            <button className="btn-lg primary" type="submit">
              Start this course
            </button>
          </form>
        )}
      </div>

      {snapshot && (
        <>
          <div className="divider" />
          <h2>Curriculum</h2>
          <p className="small faint" style={{ marginBottom: 20 }}>
            {course.totalLessons} lessons across {course.totalPhases} phases. Your
            session pins v{course.currentVersion} — it will not shift under you
            mid-course.
          </p>
          <div className="stack">
            {snapshot.phases.map((phase) => (
              <div key={phase.id} className="card">
                <div className="eyebrow" style={{ marginBottom: 10 }}>
                  Phase {phase.id} — {phase.title}
                </div>
                <ol
                  className="small muted"
                  style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 4 }}
                >
                  {phase.lessons.map((l) => (
                    <li key={l.id} value={l.id}>
                      {l.title}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
