import Link from "next/link";
import type { Metadata } from "next";
import { count, desc, eq, inArray } from "drizzle-orm";
import { ArrowRightIcon, PlusIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { buildJobs, courses, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { plural, relativeTime } from "@/lib/format";
import { CourseCardBody, cardClass } from "@/components/course/course-card";
import { StatusBadge, nextStep, stageOf, type CourseState } from "@/components/studio/status";
import { PlanArt } from "@/components/marketing/art";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Studio" };

export default async function StudioHome() {
  const user = await requireUser();

  const rows = await db
    .select({
      id: courses.id,
      slug: courses.slug,
      name: courses.name,
      tags: courses.tags,
      published: courses.published,
      currentVersion: courses.currentVersion,
      totalLessons: courses.totalLessons,
      updatedAt: courses.updatedAt,
    })
    .from(courses)
    .where(eq(courses.creatorId, user.id))
    .orderBy(desc(courses.updatedAt));

  const ids = rows.map((r) => r.id);

  // Source counts as their own grouped query rather than a correlated subquery
  // in the select list: the subquery came back unaliased, so every row read as
  // zero sources and a fully built course was told to go and add some.
  const [sourceRows, jobs] = ids.length
    ? await Promise.all([
        db
          .select({ courseId: courseSources.courseId, n: count() })
          .from(courseSources)
          .where(inArray(courseSources.courseId, ids))
          .groupBy(courseSources.courseId),
        db
          .select({ courseId: buildJobs.courseId, status: buildJobs.status })
          .from(buildJobs)
          .where(inArray(buildJobs.courseId, ids))
          .orderBy(desc(buildJobs.createdAt)),
      ])
    : [[], []];

  const sourceCount = new Map(sourceRows.map((r) => [r.courseId, Number(r.n)]));
  // Latest build per course, so a card can say what it is actually waiting on.
  const latest = new Map<string, string>();
  for (const j of jobs) if (!latest.has(j.courseId)) latest.set(j.courseId, j.status);

  const items = rows.map((r) => {
    const state: CourseState = {
      id: r.id,
      sources: sourceCount.get(r.id) ?? 0,
      version: r.currentVersion,
      published: r.published,
      job: latest.get(r.id),
    };
    return { r, state, next: nextStep(state), stage: stageOf(state) };
  });

  const tally = {
    published: items.filter((i) => i.stage === "published").length,
    waiting: items.filter((i) => i.stage === "built").length,
    attention: items.filter((i) => i.next.urgent).length,
  };

  return (
    <div className="pg cs-home">
      <header className="pg-head ui-rise">
        <div>
          <h1 className="pg-title">Studio</h1>
          <p className="pg-sub">
            {rows.length === 0
              ? "Courses you build live here, with their sources, reviews and publishing."
              : [
                  plural(rows.length, "course"),
                  tally.published ? `${tally.published} published` : null,
                  tally.waiting ? `${tally.waiting} waiting to publish` : null,
                  tally.attention ? `${tally.attention} need${tally.attention === 1 ? "s" : ""} you` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </p>
        </div>
        <div className="pg-actions">
          <Link href="/create" className="ui-btn primary">
            <PlusIcon size={16} weight="bold" /> New course
          </Link>
        </div>
      </header>

      {rows.length === 0 ? (
        <section className="cs-empty tone-lav">
          <div className="cs-empty-art">
            <PlanArt />
          </div>
          <div>
            <h2>Build your first course</h2>
            <p>
              Say what it should teach and hand over the material. Studio plans the curriculum from what is actually
              in there, writes it, and checks every lesson against its sources.
            </p>
            <Link href="/create" className="ui-btn primary lg">
              Start a course <ArrowRightIcon size={16} weight="bold" />
            </Link>
          </div>
        </section>
      ) : (
        <div className="cs-grid ui-stagger">
          {items.map(({ r, state, next }) => (
            <article key={r.id} className="cs-proj">
              <Link href={`/studio/${r.id}`} className={cardClass(r, "cs-proj-card")}>
                <CourseCardBody
                  course={r}
                  badge={<StatusBadge state={state} />}
                  foot={
                    <>
                      <span>
                        {r.currentVersion ? `v${r.currentVersion}` : "Not built"}
                        {r.totalLessons ? ` · ${plural(r.totalLessons, "lesson")}` : ""}
                      </span>
                      <span>Edited {relativeTime(r.updatedAt.toISOString())}</span>
                    </>
                  }
                />
              </Link>
              <Link href={next.href} className="cs-proj-next" data-urgent={next.urgent || undefined}>
                <span className="cs-proj-next-icon">
                  <next.icon size={15} weight="bold" />
                </span>
                <span>
                  <b>{next.label}</b>
                  <small>{next.why}</small>
                </span>
                <ArrowRightIcon size={14} />
              </Link>
            </article>
          ))}

          <Link href="/create" className="cs-new">
            <span className="cs-new-icon">
              <PlusIcon size={22} weight="bold" />
            </span>
            <b>New course</b>
            <small>From a goal and the material you trust</small>
          </Link>
        </div>
      )}
    </div>
  );
}
