import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { and, eq, or } from "drizzle-orm";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BookOpenTextIcon,
  CaretDownIcon,
  ChatsCircleIcon,
  CheckIcon,
  CodeIcon,
  EyeSlashIcon,
  FileTextIcon,
  LockSimpleIcon,
  PencilRulerIcon,
  PuzzlePieceIcon,
  SealCheckIcon,
} from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { courses, enrollments, progress, users } from "@/lib/db/schema";
import { getUser } from "@/lib/auth";
import { exerciseLessonIds, loadSnapshot } from "@/lib/course/snapshot";
import { enroll } from "@/app/actions/enrollment";
import { duration as minutesLabel, plural, price } from "@/lib/format";
import { courseTheme } from "@/lib/ui/course-theme";
import { CourseArt } from "@/components/ui/course-art";
import { CourseGlyph } from "@/components/ui/glyph";
import { Avatar, LEVEL, Ring } from "@/components/ui/bits";
import { CopyLink } from "@/components/course/copy-link";

export const dynamic = "force-dynamic";

async function findCourse(slug: string, userId: string | null) {
  // A creator can see their own course before it is published; nobody else can.
  const visible = userId
    ? or(eq(courses.published, true), eq(courses.creatorId, userId))
    : eq(courses.published, true);
  return db.query.courses.findFirst({ where: and(eq(courses.slug, slug), visible) });
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const course = await db.query.courses.findFirst({
    where: and(eq(courses.slug, slug), eq(courses.published, true)),
  });
  if (!course) return { title: "Course" };
  return { title: course.name, description: course.description };
}

const TAUGHT = [
  {
    icon: ChatsCircleIcon,
    title: "One idea at a time",
    body: "The tutor teaches a concept, checks it landed, and slows down where you push back.",
  },
  {
    icon: PuzzlePieceIcon,
    title: "Built for what you missed",
    body: "When an explanation is not working, it draws a small interactive piece for that exact gap.",
  },
  {
    icon: LockSimpleIcon,
    title: "Nothing invented",
    body: "Every lesson was written only from the sources below. Ask about anything else and it will say so.",
  },
];

export default async function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await getUser();
  const course = await findCourse(slug, user?.id ?? null);
  if (!course) notFound();

  const [creator, enrolled, prog, snapshot] = await Promise.all([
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
    user
      ? db.query.progress.findFirst({
          where: and(eq(progress.learnerId, user.id), eq(progress.courseId, course.id)),
        })
      : null,
    course.currentVersion ? loadSnapshot(course.id, course.currentVersion).catch(() => null) : null,
  ]);
  const exercises = snapshot ? await exerciseLessonIds(snapshot.dir) : new Set<number>();

  const theme = courseTheme(course.id, [course.name, ...course.tags]);
  const isOwner = user?.id === course.creatorId;
  const done = new Set(enrolled ? (prog?.completedLessons ?? []) : []);
  const lessons = snapshot?.phases.flatMap((p) => p.lessons) ?? [];
  const totalMinutes = lessons.reduce((n, l) => n + (l.estimatedMinutes || 0), 0);
  const lessonCount = lessons.length || course.totalLessons;
  const phaseCount = snapshot?.phases.length || course.totalPhases;
  const pct = enrolled && lessonCount ? done.size / lessonCount : 0;
  const finished = enrolled && lessonCount > 0 && done.size >= lessonCount;
  const current = enrolled
    ? (lessons.find((l) => l.id === prog?.currentLesson && !done.has(l.id)) ?? lessons.find((l) => !done.has(l.id)))
    : undefined;
  const sources = (snapshot?.sourceManifest.sources ?? []).filter((s) => s.title || s.type === "url");
  const audience = snapshot?.metadata.targetAudience?.trim();
  const prereqs = snapshot?.metadata.prerequisites ?? [];

  return (
    <div className={`pg cp-page tone-${theme.tone}`}>
      <div className="cp-top">
        <Link href="/courses" className="ui-btn ghost sm">
          <ArrowLeftIcon size={14} /> Explore
        </Link>
        <div className="cp-top-actions">
          {isOwner ? (
            <Link href={`/studio/${course.id}`} className="ui-btn ghost sm">
              <PencilRulerIcon size={14} /> Edit in Studio
            </Link>
          ) : null}
          {course.published ? <CopyLink path={`/courses/${course.slug}`} /> : null}
        </div>
      </div>

      {!course.published && isOwner ? (
        <p className="cp-draft" role="status">
          <EyeSlashIcon size={16} />
          <span>
            <strong>Draft.</strong> Only you can see this page.{" "}
            <Link href={`/studio/${course.id}/publish`}>Publishing settings</Link>
          </span>
        </p>
      ) : null}

      <section className="cp-hero ui-rise">
        <CourseArt shape={theme.shape} className="cp-art a" />
        <CourseArt shape={theme.shape === "burst" ? "petals" : "burst"} className="cp-art b" />

        <div className="cp-hero-main">
          <div className="cp-hero-badges">
            <CourseGlyph glyph={theme.glyph} size="lg" />
            <span className="ui-badge lg cp-level">{LEVEL[course.difficulty]}</span>
          </div>
          <h1 className="cp-title">{course.name}</h1>
          <p className="cp-desc">{course.description}</p>
          <div className="cp-by">
            <Avatar name={creator?.name || "Unknown"} size={30} />
            <span>
              Built by <b>{creator?.name || "Unknown"}</b>
              {course.currentVersion ? <> · v{course.currentVersion}</> : null}
            </span>
          </div>
        </div>

        <aside className="cp-cta" aria-label="Start">
          {enrolled ? (
            <div className="cp-cta-progress">
              <Ring value={pct} size={46} stroke={4} />
              <span>
                <b>{Math.round(pct * 100)}%</b>
                <small>
                  {finished ? "Finished" : current ? `Next: lesson ${current.id}` : `${done.size} of ${lessonCount} done`}
                </small>
              </span>
            </div>
          ) : (
            <p className="cp-cta-price">
              <b>{price(course.price)}</b>
              <small>{price(course.price) === "Free" ? "Progress saved per course" : "One time"}</small>
            </p>
          )}

          {!user ? (
            <Link href="/login" className="ui-btn primary lg block">
              Sign in to start <ArrowRightIcon size={16} weight="bold" />
            </Link>
          ) : enrolled ? (
            <Link href={`/learn/${course.id}`} className="ui-btn primary lg block">
              {finished ? "Review the course" : done.size ? "Continue" : "Start the first lesson"}{" "}
              <ArrowRightIcon size={16} weight="bold" />
            </Link>
          ) : course.currentVersion && course.published ? (
            <form action={enroll.bind(null, course.id)}>
              <button type="submit" className="ui-btn primary lg block">
                Start this course <ArrowRightIcon size={16} weight="bold" />
              </button>
            </form>
          ) : (
            <p className="cp-cta-note">
              <LockSimpleIcon size={15} />
              {course.currentVersion
                ? "Publish it to start a session."
                : "Not built yet, so there is nothing to teach."}
            </p>
          )}

          <ul className="cp-facts">
            <li>
              <BookOpenTextIcon size={18} />
              <span>
                <b>{lessonCount || "-"}</b> lessons
              </span>
            </li>
            <li>
              <SealCheckIcon size={18} />
              <span>
                <b>{phaseCount || "-"}</b> {phaseCount === 1 ? "part" : "parts"}
              </span>
            </li>
            <li>
              <CodeIcon size={18} />
              <span>
                <b>{exercises.size}</b> {exercises.size === 1 ? "exercise" : "exercises"}
              </span>
            </li>
            <li>
              <FileTextIcon size={18} />
              <span>
                <b>{totalMinutes ? minutesLabel(totalMinutes) : course.estimatedHours ? `${course.estimatedHours}h` : "-"}</b>{" "}
                reading
              </span>
            </li>
          </ul>
        </aside>
      </section>

      <div className="cp-body">
        <section className="cp-main" aria-labelledby="cp-h-cover">
          <div className="cp-sec-head">
            <h2 id="cp-h-cover" className="pg-sec-title">
              What you will cover
            </h2>
            {course.currentVersion ? (
              <span className="cp-sec-note">Your session stays on v{course.currentVersion} even if it is rebuilt.</span>
            ) : null}
          </div>

          {snapshot ? (
            <div className="cp-phases ui-stagger">
              {snapshot.phases.map((phase, pi) => {
                const mins = phase.lessons.reduce((m, l) => m + (l.estimatedMinutes || 0), 0);
                const phaseDone = phase.lessons.filter((l) => done.has(l.id)).length;
                const complete = enrolled && phaseDone === phase.lessons.length;
                return (
                  <details key={phase.id} className="cp-phase" open data-complete={complete || undefined}>
                    <summary>
                      <span className="cp-phase-n">{complete ? <CheckIcon size={14} weight="bold" /> : pi + 1}</span>
                      <span className="cp-phase-title">
                        <b>{phase.title}</b>
                        <small>
                          {plural(phase.lessons.length, "lesson")}
                          {mins ? ` · ${minutesLabel(mins)}` : ""}
                          {enrolled && phaseDone > 0 && !complete ? ` · ${phaseDone} done` : ""}
                        </small>
                      </span>
                      <CaretDownIcon size={16} className="cp-phase-caret" />
                    </summary>
                    <ol className="cp-lessons">
                      {phase.lessons.map((l) => {
                        const isDone = done.has(l.id);
                        const here = current?.id === l.id;
                        return (
                          <li key={l.id} data-done={isDone || undefined} data-here={here || undefined}>
                            <span className="cp-lesson-mark">
                              {isDone ? <CheckIcon size={11} weight="bold" /> : l.id}
                            </span>
                            <span className="cp-lesson-main">
                              <span className="cp-lesson-title">{l.title}</span>
                              {l.objectives?.[0] ? <span className="cp-lesson-obj">{l.objectives[0]}</span> : null}
                            </span>
                            <span className="cp-lesson-meta">
                              {here ? <span className="ui-badge cp-here">You are here</span> : null}
                              {exercises.has(l.id) ? (
                                <span className="cp-ex" title="Has a graded exercise">
                                  <CodeIcon size={12} weight="bold" /> Exercise
                                </span>
                              ) : null}
                              {l.estimatedMinutes ? <span className="cp-mins">{l.estimatedMinutes} min</span> : null}
                            </span>
                          </li>
                        );
                      })}
                    </ol>
                  </details>
                );
              })}
            </div>
          ) : (
            <div className="ui-empty">
              <p className="ui-empty-title">
                {course.currentVersion ? "The curriculum could not be read" : "No curriculum yet"}
              </p>
              <p className="ui-empty-body">
                {course.currentVersion
                  ? `The snapshot for v${course.currentVersion} is missing on this server.`
                  : "It appears here once the course has been built."}
              </p>
            </div>
          )}
        </section>

        <aside className="cp-side">
          {audience || prereqs.length ? (
            <section className="cp-card">
              {audience ? (
                <>
                  <h3 className="cp-card-title">Who it is for</h3>
                  <p className="cp-card-body">{audience}</p>
                </>
              ) : null}
              {prereqs.length ? (
                <>
                  <h3 className="cp-card-title">Before you start</h3>
                  <ul className="cp-list">
                    {prereqs.slice(0, 6).map((p) => (
                      <li key={p}>
                        <CheckIcon size={12} weight="bold" />
                        {p}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </section>
          ) : null}

          <section className="cp-card">
            <h3 className="cp-card-title">How it is taught</h3>
            <ul className="cp-taught">
              {TAUGHT.map(({ icon: Icon, title, body }) => (
                <li key={title}>
                  <span className="cp-taught-icon">
                    <Icon size={17} />
                  </span>
                  <span>
                    <b>{title}</b>
                    <small>{body}</small>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {sources.length ? (
            <section className="cp-card">
              <h3 className="cp-card-title">
                Built from <span className="cp-n">{sources.length}</span>
              </h3>
              <ul className="cp-sources">
                {sources.slice(0, 8).map((s, i) => (
                  <li key={`${s.hash}-${i}`}>
                    <FileTextIcon size={14} />
                    <span>{s.title || s.uri}</span>
                  </li>
                ))}
                {sources.length > 8 ? <li className="cp-more">and {sources.length - 8} more</li> : null}
              </ul>
            </section>
          ) : null}

          {course.tags.length ? (
            <div className="cp-tags">
              {course.tags.slice(0, 8).map((t) => (
                <Link key={t} href={`/courses?tag=${encodeURIComponent(t)}`} className="ui-tag">
                  {t}
                </Link>
              ))}
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
