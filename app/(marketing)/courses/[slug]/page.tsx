import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses } from "@/lib/db/schema";
import { getUser } from "@/lib/auth";
import { loadSnapshot } from "@/lib/course/snapshot";
import { enroll } from "@/app/actions/enrollment";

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
  const snapshot = course.currentVersion
    ? await loadSnapshot(course.id, course.currentVersion).catch(() => null)
    : null;

  const enrollAction = enroll.bind(null, course.id);

  return (
    <>
      <h1 style={{ marginBottom: 6 }}>{course.name}</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        {course.description}
      </p>
      <p>
        <span className="tag">{course.difficulty}</span>
        <span className="tag">{course.totalLessons} lessons</span>
        <span className="tag">{course.totalPhases} phases</span>
        {course.estimatedHours ? (
          <span className="tag">~{course.estimatedHours}h</span>
        ) : null}
        <span className="tag">v{course.currentVersion ?? "—"}</span>
      </p>

      {user ? (
        <form action={enrollAction} style={{ margin: "20px 0 32px" }}>
          <button className="primary" type="submit">
            Start learning
          </button>
        </form>
      ) : (
        <p style={{ margin: "20px 0 32px" }}>
          <Link href="/login" className="button">
            Sign in to start
          </Link>
        </p>
      )}

      {snapshot && (
        <>
          <h2>Curriculum</h2>
          {snapshot.phases.map((phase) => (
            <div key={phase.id} className="card" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: "0 0 8px" }}>
                Phase {phase.id} — {phase.title}
              </h3>
              <ol className="muted small" style={{ margin: 0, paddingLeft: 20 }}>
                {phase.lessons.map((l) => (
                  <li key={l.id} value={l.id}>
                    {l.title}
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </>
      )}
    </>
  );
}
