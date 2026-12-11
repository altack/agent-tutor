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
  GlobeIcon,
  LockSimpleIcon,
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
import { PublishToggle } from "@/components/course/publish-toggle";
import { AudioPanel } from "@/components/course/audio-panel";
import { CourseTabs } from "@/components/course/course-tabs";
import { loadCourseAudio } from "@/lib/course/audio-status";
import { isReviewPage } from "@/lib/course/review-pages";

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
    body: "It teaches one concept, checks you got it, and slows down when you push back.",
  },
  {
    icon: PuzzlePieceIcon,
    title: "Help where you're stuck",
    body: "If an explanation isn't working, it builds a small widget for that exact gap.",
  },
  {
    icon: LockSimpleIcon,
    title: "Nothing made up",
    body: "Every lesson comes only from the sources below. Ask about anything else and it'll tell you.",
  },
];

export default async function CoursePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { slug } = await params;
  const { tab } = await searchParams;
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
  // The owner's audio controls; nobody else sees how the voice gets made.
  const audio = isOwner && course.currentVersion ? await loadCourseAudio(course.id, course.currentVersion) : null;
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

  const lessonsView = (
    <>
      <div className="cp-sec-head">
        <h2 id="cp-h-cover" className="pg-sec-title">
          What you&apos;ll learn
        </h2>
        {course.currentVersion ? (
          <span className="cp-sec-note">You stay on v{course.currentVersion}, even if it&apos;s rebuilt.</span>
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
            {course.currentVersion ? "Couldn't load the lessons" : "No lessons yet"}
          </p>
          <p className="ui-empty-body">
            {course.currentVersion
              ? `The files for v${course.currentVersion} are missing on this server.`
              : "They show up here once the course is built."}
          </p>
        </div>
      )}
    </>
  );

  return (
    <div className={`pg cp-page tone-${theme.tone}`}>
      <div className="cp-top">
        <Link href="/courses" className="ui-btn ghost sm">
          <ArrowLeftIcon size={14} /> Explore
        </Link>
        <div className="cp-top-actions">
          {isOwner && course.published ? (
            <PublishToggle courseId={course.id} published canPublish={Boolean(course.currentVersion)} />
          ) : null}
          {course.published ? <CopyLink path={`/courses/${course.slug}`} /> : null}
        </div>
      </div>

      {!course.published && isOwner ? (
        <p className="cp-draft" role="status">
          <EyeSlashIcon size={16} />
          <span>
            <strong>Draft.</strong> Only you can see this page.
          </span>
          <PublishToggle courseId={course.id} published={false} canPublish={Boolean(course.currentVersion)} />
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
              <small>{price(course.price) === "Free" ? "Your progress is saved" : "One time"}</small>
            </p>
          )}

          {!user ? (
            <Link href="/login" className="ui-btn primary lg block">
              Sign in to start <ArrowRightIcon size={16} weight="bold" />
            </Link>
          ) : enrolled ? (
            <Link href={`/learn/${course.id}`} className="ui-btn primary lg block">
              {finished ? "Review course" : done.size ? "Continue" : "Start lesson 1"}{" "}
              <ArrowRightIcon size={16} weight="bold" />
            </Link>
          ) : isOwner && course.currentVersion ? (
            // A draft is readable by the one who made it: the learn page
            // enrols its creator. Read it before deciding to publish.
            <Link href={`/learn/${course.id}`} className="ui-btn primary lg block">
              {course.published ? "Start course" : "Read the draft"} <ArrowRightIcon size={16} weight="bold" />
            </Link>
          ) : isOwner ? (
            <Link href={`/build/${course.id}`} className="ui-btn outline lg block">
              Follow the build <ArrowRightIcon size={16} weight="bold" />
            </Link>
          ) : course.currentVersion && course.published ? (
            <form action={enroll.bind(null, course.id)}>
              <button type="submit" className="ui-btn primary lg block">
                Start course <ArrowRightIcon size={16} weight="bold" />
              </button>
            </form>
          ) : (
            <p className="cp-cta-note">
              <LockSimpleIcon size={15} />
              {course.currentVersion
                ? "Publish it to start learning."
                : "Not built yet. Nothing to teach."}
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
          {audio && course.currentVersion ? (
            <CourseTabs
              initial={tab === "audio" ? "audio" : "lessons"}
              lessonCount={lessonCount}
              audioLabel={`${audio.ready}/${audio.total}`}
              audioLive={audio.live}
              lessons={lessonsView}
              audio={<AudioPanel courseId={course.id} version={course.currentVersion} initial={audio} />}
            />
          ) : (
            lessonsView
          )}
        </section>

        <aside className="cp-side">
          {audience || prereqs.length ? (
            <section className="cp-card">
              {audience ? (
                <>
                  <h3 className="cp-card-title">Who it&apos;s for</h3>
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
            <h3 className="cp-card-title">How it&apos;s taught</h3>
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
                  <li key={`${s.hash}-${i}`} title={isReviewPage(s.uri) ? "Official docs the review read to fill a gap" : undefined}>
                    {isReviewPage(s.uri) ? <GlobeIcon size={14} /> : <FileTextIcon size={14} />}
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
