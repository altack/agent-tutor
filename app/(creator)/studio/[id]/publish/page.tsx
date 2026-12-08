import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { ArrowRightIcon, CheckIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { loadSnapshot } from "@/lib/course/snapshot";
import { reviewCourse } from "@/lib/studio/review";
import { CourseCardBody, cardClass } from "@/components/course/course-card";
import { LEVEL, Ring } from "@/components/ui/bits";
import { DeleteCourse, PublishControls } from "@/components/studio/publish-controls";
import { plural } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Publish · Studio" };

export default async function PublishPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const course = await ownedCourse(id, user.id).catch(() => null);
  if (!course) notFound();

  const [snapshot, sources] = await Promise.all([
    course.currentVersion
      ? loadSnapshot(course.id, course.currentVersion).catch(() => null)
      : null,
    db.query.courseSources.findMany({ where: eq(courseSources.courseId, id) }),
  ]);

  const findings = reviewCourse({
    course,
    snapshot,
    sourceCount: sources.length,
    sourceUris: sources.map((s) => s.uri),
    sourceTitles: new Map(sources.map((s) => [s.uri, s.title ?? s.uri])),
  });
  const blocking = findings.filter((f) => f.severity === "must").length;

  // Everything here is a state the database can actually answer for.
  const checklist = [
    {
      ok: course.name.trim().length >= 3,
      label: "It has a name",
      note: course.name,
      href: `/studio/${id}`,
    },
    {
      ok: course.description.trim().length >= 40,
      label: "The description says what someone will be able to do",
      note: `${course.description.trim().length} characters`,
      href: `/studio/${id}`,
    },
    {
      ok: course.tags.length > 0,
      label: "It has subject tags",
      note: course.tags.length ? course.tags.join(", ") : "none set",
      href: `/studio/${id}`,
    },
    {
      ok: sources.length > 0,
      label: "It has source material",
      note: plural(sources.length, "source"),
      href: `/studio/${id}/sources`,
    },
    {
      ok: Boolean(course.currentVersion),
      label: "It has been built",
      note: course.currentVersion ? `v${course.currentVersion}` : "never built",
      href: `/studio/${id}/sources`,
    },
    {
      ok: course.totalLessons > 0,
      label: "There are lessons to teach",
      note: plural(course.totalLessons, "lesson"),
      href: `/studio/${id}/curriculum`,
    },
    {
      ok: blocking === 0,
      label: "The publishing checks pass",
      note: blocking === 0 ? "all clear" : `${plural(blocking, "item")} to fix`,
      href: `/studio/${id}/review`,
    },
  ];

  const done = checklist.filter((c) => c.ok).length;

  return (
    <>
      <div className="cs-intro">
        <div>
          <h2>Publish</h2>
          <p>Publishing lists the course in Explore so anyone can start it. Unpublishing takes it out and deletes nothing.</p>
        </div>
      </div>

      <div className="cs-split">
        <div className="cs-stack">
          <PublishControls
            courseId={course.id}
            slug={course.slug}
            published={course.published}
            canPublish={Boolean(course.currentVersion)}
            blocking={blocking}
          />

          <section className="cs-panel" aria-labelledby="pub-ready">
            <div className="cs-ready-head">
              <Ring value={done / checklist.length} size={44} stroke={4} />
              <div>
                <h3 id="pub-ready">
                  {done === checklist.length ? "Everything is in place" : `${done} of ${checklist.length} in place`}
                </h3>
                <p>What a learner needs before they can be taught it. Each row links to where it is fixed.</p>
              </div>
            </div>
            <ul className="cs-checklist">
              {checklist.map((c) => (
                <li key={c.label}>
                  <Link href={c.href} className="cs-check" data-ok={c.ok || undefined}>
                    <span className="cs-check-mark">
                      {c.ok ? <CheckIcon size={12} weight="bold" /> : null}
                    </span>
                    <span>
                      <b>{c.label}</b>
                      <small>{c.note}</small>
                    </span>
                    {c.ok ? null : (
                      <span className="cs-check-fix">
                        Fix <ArrowRightIcon size={12} />
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <DeleteCourse courseId={course.id} slug={course.slug} />
        </div>

        <aside className="cs-aside">
          <div className="cs-preview">
            <p className="cs-preview-label">In Explore</p>
            <div className={cardClass(course, "cs-preview-card")}>
              <CourseCardBody
                course={course}
                desc={course.description}
                foot={
                  <>
                    <span>{LEVEL[course.difficulty]}</span>
                    {course.totalLessons ? <span>{plural(course.totalLessons, "lesson")}</span> : null}
                  </>
                }
              />
            </div>
          </div>

          <section className="cs-panel" aria-labelledby="pub-addr">
            <div className="cs-panel-head">
              <h3 id="pub-addr">Address</h3>
            </div>
            <p className="cs-addr">/courses/{course.slug}</p>
            <p className="cs-panel-note cs-tight">Fixed when the course was created, so links keep working.</p>
          </section>

          <section className="cs-panel muted" aria-labelledby="pub-access">
            <div className="cs-panel-head">
              <h3 id="pub-access">Access</h3>
            </div>
            <p className="cs-panel-note cs-tight">
              Free on this instance. Pricing is modelled but not connected to a payment provider, so there is nothing to
              set.
            </p>
          </section>
        </aside>
      </div>
    </>
  );
}
