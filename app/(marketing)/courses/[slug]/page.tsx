import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { and, eq, or } from "drizzle-orm";
import {
  ArrowRightIcon,
  CheckIcon,
  EyeSlashIcon,
  LockSimpleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { courses, enrollments, users } from "@/lib/db/schema";
import { getUser } from "@/lib/auth";
import { loadSnapshot } from "@/lib/course/snapshot";
import { enroll } from "@/app/actions/enrollment";
import { Cover } from "@/components/ui/cover";
import { duration, hours, plural, price } from "@/lib/format";

export const dynamic = "force-dynamic";

const LEVEL: Record<string, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

async function findCourse(slug: string, userId: string | null) {
  // A creator can see their own course before it is published; nobody else can.
  const visible = userId
    ? or(eq(courses.published, true), eq(courses.creatorId, userId))
    : eq(courses.published, true);
  return db.query.courses.findFirst({
    where: and(eq(courses.slug, slug), visible),
  });
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const course = await db.query.courses.findFirst({
    where: and(eq(courses.slug, slug), eq(courses.published, true)),
  });
  if (!course) return { title: "Course" };
  return { title: course.name, description: course.description };
}

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const user = await getUser();
  const course = await findCourse(slug, user?.id ?? null);
  if (!course) notFound();

  const [creator, enrolled, snapshot] = await Promise.all([
    db.query.users.findFirst({ where: eq(users.id, course.creatorId) }),
    user
      ? db.query.enrollments.findFirst({
          where: and(
            eq(enrollments.learnerId, user.id),
            eq(enrollments.courseId, course.id),
            eq(enrollments.status, "active"),
          ),
        })
      : null,
    course.currentVersion
      ? loadSnapshot(course.id, course.currentVersion).catch(() => null)
      : null,
  ]);

  const isOwner = user?.id === course.creatorId;
  const subject = `${course.name} ${course.tags.join(" ")} ${course.description}`;
  const totalMinutes =
    snapshot?.phases.reduce(
      (n, p) => n + p.lessons.reduce((m, l) => m + (l.estimatedMinutes || 0), 0),
      0,
    ) ?? 0;

  return (
    <div className="page">
      {!course.published && isOwner && (
        <p className="notice notice-warn" style={{ marginTop: "var(--s5)" }}>
          <EyeSlashIcon size={16} />
          <span>
            <strong>Draft.</strong> Only you can see this page.{" "}
            <Link href={`/studio/${course.id}/publish`} style={{ textDecoration: "underline" }}>
              Publishing settings
            </Link>
          </span>
        </p>
      )}

      <section className="detail-top">
        <div className="stack-4">
          <div className="meta">
            <span>{LEVEL[course.difficulty]}</span>
            <span>{creator?.name ?? "Unknown"}</span>
          </div>

          <h1>{course.name}</h1>
          <p className="lede" style={{ fontSize: "1.125rem" }}>
            {course.description}
          </p>

          {course.tags.length > 0 && (
            <div className="cluster-tight" style={{ marginTop: "var(--s2)" }}>
              {course.tags.slice(0, 6).map((t) => (
                <Link key={t} href={`/courses?tag=${encodeURIComponent(t)}`} className="btn btn-sm">
                  {t}
                </Link>
              ))}
            </div>
          )}
        </div>

        <aside className="detail-aside">
          <Cover seed={course.slug} subject={subject} shape="wide" />

          <div className="stack-3">
            {!user ? (
              <Link href="/login" className="btn btn-primary btn-lg btn-block">
                Sign in to start
              </Link>
            ) : enrolled ? (
              <Link href={`/learn/${course.id}`} className="btn btn-primary btn-lg btn-block">
                Continue
                <ArrowRightIcon size={17} weight="bold" />
              </Link>
            ) : course.currentVersion ? (
              <form action={enroll.bind(null, course.id)}>
                <button type="submit" className="btn btn-primary btn-lg btn-block">
                  Start this course
                  <ArrowRightIcon size={17} weight="bold" />
                </button>
              </form>
            ) : (
              <p className="notice">
                <LockSimpleIcon size={16} />
                <span>This course has not been built yet, so there is nothing to teach.</span>
              </p>
            )}

            <p className="micro faint" style={{ textAlign: "center" }}>
              {price(course.price) === "Free"
                ? "Free. Your progress is saved per course."
                : `${price(course.price)} one time.`}
            </p>
          </div>

          <dl className="spec">
            <div className="spec-row">
              <dt>Lessons</dt>
              <dd>{course.totalLessons || "-"}</dd>
            </div>
            <div className="spec-row">
              <dt>Phases</dt>
              <dd>{course.totalPhases || "-"}</dd>
            </div>
            <div className="spec-row">
              <dt>Reading time</dt>
              <dd>{totalMinutes ? duration(totalMinutes) : hours(course.estimatedHours)}</dd>
            </div>
            <div className="spec-row">
              <dt>Version</dt>
              <dd className="mono">{course.currentVersion ? `v${course.currentVersion}` : "-"}</dd>
            </div>
          </dl>
        </aside>
      </section>

      {snapshot ? (
        <section className="section-tight" style={{ maxWidth: 820 }}>
          <div className="section-head">
            <div>
              <h2 className="display-m">What you will cover</h2>
              <p className="small dim" style={{ marginTop: "var(--s2)", maxWidth: "56ch" }}>
                Your session pins v{course.currentVersion}. If this course is
                rebuilt while you are partway through, the curriculum will not
                shift underneath you.
              </p>
            </div>
          </div>

          <div className="curric">
            {snapshot.phases.map((phase, pi) => {
              const mins = phase.lessons.reduce((m, l) => m + (l.estimatedMinutes || 0), 0);
              return (
                <div className="curric-phase" key={phase.id}>
                  <div className="curric-phase-head">
                    <span className="curric-phase-n">{String(pi + 1).padStart(2, "0")}</span>
                    <h3 className="title-m">{phase.title}</h3>
                    <span className="spacer" />
                    <span className="micro faint">
                      {plural(phase.lessons.length, "lesson")}
                      {mins ? ` · ${duration(mins)}` : ""}
                    </span>
                  </div>
                  {phase.lessons.map((l) => (
                    <div className="curric-lesson" key={l.id}>
                      <span className="curric-n">{l.id}</span>
                      <span className="curric-title">{l.title}</span>
                      <span className="curric-mins">
                        {l.estimatedMinutes ? `${l.estimatedMinutes}m` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        course.currentVersion && (
          <section className="section-tight">
            <p className="notice notice-warn">
              <EyeSlashIcon size={16} />
              <span>
                The curriculum for v{course.currentVersion} could not be read
                from disk. The course is still listed, but the snapshot is
                missing on this server.
              </span>
            </p>
          </section>
        )
      )}

      <section className="section-tight" style={{ maxWidth: 660 }}>
        <div className="section-head">
          <h2 className="display-m">How this one gets taught</h2>
        </div>
        <ul className="stack-3">
          {[
            "Lessons arrive one concept at a time, and the tutor watches which ones you push back on.",
            "When an explanation is not landing, it builds a small interactive piece for that specific misunderstanding.",
            "Nothing is invented. Every lesson was written from the source material this course was built on.",
          ].map((line) => (
            <li key={line} className="row" style={{ alignItems: "flex-start", gap: "var(--s3)" }}>
              <CheckIcon
                size={15}
                weight="bold"
                style={{ color: "var(--accent)", marginTop: 5, flex: "0 0 auto" }}
              />
              <span className="dim">{line}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
