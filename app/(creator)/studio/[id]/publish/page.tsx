import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { CheckCircleIcon, CircleIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { loadSnapshot } from "@/lib/course/snapshot";
import { reviewCourse } from "@/lib/studio/review";
import { Cover } from "@/components/ui/cover";
import { PublishControls } from "@/components/studio/publish-controls";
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

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>Publish</h1>
          <p className="studio-head-sub">
            Publishing lists the course in the catalogue so anyone can start it.
            Unpublishing takes it back out and deletes nothing.
          </p>
        </div>
      </header>

      <div className="editor">
        <div className="editor-canvas" style={{ maxWidth: 620 }}>
          <section className="stack-4">
            <h2 className="title-l">Before it goes out</h2>
            <div className="checklist">
              {checklist.map((c) => (
                <Link key={c.label} href={c.href} className="check" data-ok={c.ok}>
                  {c.ok ? (
                    <CheckCircleIcon size={16} weight="fill" />
                  ) : (
                    <CircleIcon size={16} />
                  )}
                  <span>
                    <span className="check-label">{c.label}</span>
                    <span className="check-note">
                      {c.note}
                    </span>
                  </span>
                  <span className="micro faint">{c.ok ? "" : "Fix"}</span>
                </Link>
              ))}
            </div>
          </section>

          <div className="rule" style={{ marginBlock: "var(--s5)" }} />

          <PublishControls
            courseId={course.id}
            slug={course.slug}
            published={course.published}
            canPublish={Boolean(course.currentVersion)}
            blocking={blocking}
          />
        </div>

        <aside className="inspector">
          <div className="inspector-group">
            <h3>How it will look</h3>
            <Cover
              seed={course.slug}
              subject={`${course.name} ${course.tags.join(" ")} ${course.description}`}
            />
            <p className="small strong">{course.name}</p>
            <p className="micro dim clamp-3">{course.description}</p>
            <p className="nano faint">
              Artwork is generated from the course slug and its tags. Changing
              the tags changes the cover.
            </p>
          </div>

          <div className="inspector-group">
            <h3>Address</h3>
            <p className="micro mono dim" style={{ wordBreak: "break-all" }}>
              /courses/{course.slug}
            </p>
            <p className="nano faint">
              Fixed when the course was created, so links to it keep working.
            </p>
          </div>

          <div className="inspector-group">
            <h3>Access</h3>
            <p className="micro faint">
              Everything is free on this instance. Pricing and payouts are
              modelled in the schema but not wired to a payment provider, so
              there is nothing here to set.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
