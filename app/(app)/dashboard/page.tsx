import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRightIcon,
  CircleNotchIcon,
  PencilSimpleLineIcon,
  PlusIcon,
} from "@phosphor-icons/react/dist/ssr";
import { requireUser } from "@/lib/auth";
import {
  browseCourses,
  continueLearning,
  enrolledIds,
  ownDrafts,
  topTags,
} from "@/lib/discovery";
import { Ask } from "@/components/learner/ask";
import {
  CategoryStrip,
  CourseRow,
  CourseTile,
  EmptyDiscovery,
  ResumeList,
  subjectOf,
} from "@/components/learner/course-bits";
import { Cover } from "@/components/ui/cover";
import type { CourseCard } from "@/lib/discovery";
import { plural, relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Learn" };

/**
 * The learner home.
 *
 * A launchpad, not a dashboard. The ask is the focal point and everything
 * underneath exists to answer the other half of the question: what if you do
 * not know exactly what you want yet.
 */
export default async function LearnerHome() {
  const learner = await requireUser();

  const [resume, mine, tags, drafts] = await Promise.all([
    continueLearning(learner.id),
    enrolledIds(learner.id),
    topTags(8),
    ownDrafts(learner.id),
  ]);

  const fresh = await browseCourses({ limit: 13, excludeIds: mine });
  const [lead, ...rest] = fresh;
  const shortCourses = await browseCourses({ sort: "short", limit: 8, excludeIds: mine });

  const firstName = learner.name.split(/[\s@]/)[0] || "there";

  return (
    <div className="page">
      <section className="home-top">
        <Ask />

        <aside className="stack-5">
          {resume.length > 0 ? (
            <div className="stack-3">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h2 className="title-m">Pick up where you left off</h2>
              </div>
              <ResumeList items={resume} />
              {resume[0] && (
                <p className="micro faint">
                  Last opened {relativeTime(resume[0].lastSessionAt)}.
                </p>
              )}
            </div>
          ) : (
            <div className="stack-3">
              <h2 className="title-m">Nothing in progress</h2>
              <p className="small dim">
                Ask for something specific, or start one of the courses below.
                Your place is kept per course, so you can hold several at once.
              </p>
            </div>
          )}

          {drafts.length > 0 && (
            <div className="stack-3">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h2 className="title-m">Your drafts</h2>
                <Link href="/studio" className="small strong dim">
                  Studio
                </Link>
              </div>
              <div className="resume">
                {drafts.map((d) => (
                  <Link key={d.id} href={`/studio/${d.id}`} className="resume-item">
                    <span
                      aria-hidden="true"
                      className="row"
                      style={{ justifyContent: "center", color: "var(--ink-3)" }}
                    >
                      {d.currentVersion ? (
                        <PencilSimpleLineIcon size={18} />
                      ) : (
                        <CircleNotchIcon size={18} />
                      )}
                    </span>
                    <span className="resume-meta">
                      <span className="resume-title truncate">{d.name}</span>
                      <span className="micro faint">
                        {d.currentVersion
                          ? `Built, ${plural(d.totalLessons, "lesson")} · not published`
                          : "Not built yet"}
                      </span>
                    </span>
                    <ArrowRightIcon size={16} className="resume-go" />
                  </Link>
                ))}
              </div>
            </div>
          )}
        </aside>
      </section>

      {fresh.length === 0 && resume.length === 0 ? (
        <section className="section-tight">
          <EmptyDiscovery
            heading="No published courses yet"
            body="Nothing has been published on this instance so far. Describe a goal above and build the first one, or seed the demo course from the README."
            action={
              <Link href="/studio/new" className="btn btn-primary">
                <PlusIcon size={16} weight="bold" />
                Create a course
              </Link>
            }
          />
        </section>
      ) : (
        <>
          {lead && (
            <section className="section-tight">
              <div className="section-head">
                <h2 className="display-m">Worth your afternoon</h2>
                <Link href="/courses" className="link-more">
                  Browse all
                  <ArrowRightIcon size={14} weight="bold" />
                </Link>
              </div>

              <div className="collection">
                <Link
                  href={`/courses/${lead.slug}`}
                  className="tile collection-lead"
                  style={{ gap: 0 }}
                >
                  <CoverLead course={lead} />
                </Link>

                <div className="listing">
                  {rest.slice(0, 6).map((c, i) => (
                    <CourseRow key={c.id} course={c} index={i} />
                  ))}
                </div>
              </div>
            </section>
          )}

          {rest.length > 6 && (
            <section className="section-tight">
              <div className="section-head">
                <h2 className="display-m">Recently published</h2>
              </div>
              <div className="rail-scroll">
                {rest.slice(6).map((c) => (
                  <CourseTile key={c.id} course={c} />
                ))}
              </div>
            </section>
          )}

          {tags.length > 0 && (
            <section className="section-tight">
              <div className="section-head">
                <h2 className="display-m">By subject</h2>
              </div>
              <CategoryStrip tags={tags} />
            </section>
          )}

          {shortCourses.length > 0 && (
            <section className="section-tight">
              <div className="section-head">
                <h2 className="display-m">Short enough to finish this week</h2>
                <Link href="/courses?sort=short" className="link-more">
                  See all
                  <ArrowRightIcon size={14} weight="bold" />
                </Link>
              </div>
              <div className="tile-grid">
                {shortCourses.slice(0, 4).map((c) => (
                  <CourseTile key={c.id} course={c} />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <p className="sr-only">Signed in as {firstName}.</p>
    </div>
  );
}

/** The lead slot in the collection band gets a larger cover and more copy. */
function CoverLead({ course }: { course: CourseCard }) {
  return (
    <>
      <Cover seed={course.slug} subject={subjectOf(course)} shape="wide" />
      <h3 className="tile-title" style={{ fontSize: "var(--fs-title-l)", marginTop: "var(--s4)" }}>
        {course.name}
      </h3>
      <p className="tile-desc clamp-3" style={{ marginTop: "var(--s2)" }}>
        {course.description}
      </p>
      <div className="meta micro" style={{ marginTop: "var(--s3)" }}>
        <span>{course.creatorName}</span>
        <span>{plural(course.totalLessons, "lesson")}</span>
      </div>
    </>
  );
}
