import Link from "next/link";
import type { Metadata } from "next";
import { count, desc, eq, inArray } from "drizzle-orm";
import {
  ArrowRightIcon,
  FileTextIcon,
  GlobeSimpleIcon,
  LightbulbFilamentIcon,
  MicrophoneStageIcon,
  PlusIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { buildJobs, courses, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { Cover } from "@/components/ui/cover";
import { plural, relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Studio" };

const STARTS = [
  {
    href: "/studio/new",
    icon: LightbulbFilamentIcon,
    title: "Start with an idea",
    sub: "Studio asks what it needs and builds from there",
    primary: true,
  },
  {
    href: "/studio/new?from=files",
    icon: FileTextIcon,
    title: "From a document",
    sub: "Notes, a spec, a runbook",
  },
  {
    href: "/studio/new?from=link",
    icon: GlobeSimpleIcon,
    title: "From a web page",
    sub: "Docs you already trust",
  },
  {
    href: "/studio/new?from=paste",
    icon: MicrophoneStageIcon,
    title: "From a transcript",
    sub: "A talk, a call, a walkthrough",
  },
];

export default async function StudioHome() {
  const user = await requireUser();

  const rows = await db
    .select({
      id: courses.id,
      slug: courses.slug,
      name: courses.name,
      description: courses.description,
      tags: courses.tags,
      published: courses.published,
      currentVersion: courses.currentVersion,
      totalLessons: courses.totalLessons,
      updatedAt: courses.updatedAt,
    })
    .from(courses)
    .where(eq(courses.creatorId, user.id))
    .orderBy(desc(courses.updatedAt));

  // Source counts as their own grouped query rather than a correlated subquery
  // in the select list: the subquery came back unaliased, so every row read as
  // zero sources and a fully built course was told to go and add some.
  const sourceRows = rows.length
    ? await db
        .select({ courseId: courseSources.courseId, n: count() })
        .from(courseSources)
        .where(
          inArray(
            courseSources.courseId,
            rows.map((r) => r.id),
          ),
        )
        .groupBy(courseSources.courseId)
    : [];
  const sourceCount = new Map(sourceRows.map((r) => [r.courseId, Number(r.n)]));

  // Latest build per course, so a row can say what it is actually waiting on.
  const jobs = rows.length
    ? await db
        .select({
          courseId: buildJobs.courseId,
          status: buildJobs.status,
          createdAt: buildJobs.createdAt,
        })
        .from(buildJobs)
        .where(
          inArray(
            buildJobs.courseId,
            rows.map((r) => r.id),
          ),
        )
        .orderBy(desc(buildJobs.createdAt))
    : [];

  const latest = new Map<string, (typeof jobs)[number]>();
  for (const j of jobs) if (!latest.has(j.courseId)) latest.set(j.courseId, j);

  const attention = rows.filter((r) => {
    const j = latest.get(r.id);
    return j?.status === "failed" || ((sourceCount.get(r.id) ?? 0) === 0 && !r.currentVersion);
  });

  return (
    <div className="page studio-home">
      <header style={{ maxWidth: "44ch", marginBottom: "var(--s6)" }}>
        <h1 className="display-l">Studio</h1>
        <p className="lede" style={{ marginTop: "var(--s3)" }}>
          Bring an idea or the material you already have. Studio turns it into a
          course somebody can actually be taught.
        </p>
      </header>

      <nav className="starts" aria-label="Ways to start">
        {STARTS.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className={s.primary ? "start start-primary" : "start"}
          >
            <s.icon size={s.primary ? 22 : 18} weight={s.primary ? "fill" : "regular"} />
            <span>
              <span className="start-title">
                {s.title}
              </span>
              <span className="start-sub">
                {s.sub}
              </span>
            </span>
          </Link>
        ))}
      </nav>

      {attention.length > 0 && (
        <section style={{ marginTop: "var(--s7)" }}>
          <div className="section-head" style={{ marginBottom: "var(--s3)" }}>
            <h2 className="title-l">Needs you</h2>
          </div>
          <div className="issues">
            {attention.map((r) => {
              const failed = latest.get(r.id)?.status === "failed";
              return (
                <Link
                  key={r.id}
                  href={failed ? `/build/${r.id}` : `/studio/${r.id}/sources`}
                  className="issue"
                  data-severity={failed ? "must" : "should"}
                >
                  <WarningCircleIcon size={16} weight="fill" />
                  <span>
                    <span className="issue-title">{r.name}</span>
                    <span className="issue-why">
                      {failed
                        ? "The last build failed. Open it to see what the builder said."
                        : "No source material yet, so there is nothing to build from."}
                    </span>
                  </span>
                  <ArrowRightIcon size={14} style={{ color: "var(--ink-3)" }} />
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <section style={{ marginTop: "var(--s7)" }}>
        <div className="section-head" style={{ marginBottom: "var(--s3)" }}>
          <h2 className="title-l">Your courses</h2>
          <Link href="/studio/new" className="link-more">
            <PlusIcon size={14} weight="bold" />
            New
          </Link>
        </div>

        {rows.length === 0 ? (
          <div className="empty">
            <h3 className="title-m">Nothing here yet</h3>
            <p className="small dim" style={{ maxWidth: "50ch" }}>
              A course starts as material you already have. Point Studio at a
              document, a page, or a set of notes and it will plan the
              curriculum from what is actually in there.
            </p>
            <Link href="/studio/new" className="btn btn-primary">
              <PlusIcon size={16} weight="bold" />
              Create a course
            </Link>
          </div>
        ) : (
          <div className="projects">
            {rows.map((r) => {
              const job = latest.get(r.id);
              const building = job?.status === "queued" || job?.status === "running";
              const state = building
                ? { cls: "status-live", label: "Building" }
                : r.published
                  ? { cls: "status-live", label: "Published" }
                  : r.currentVersion
                    ? { cls: "status-idle", label: "Built, not published" }
                    : { cls: "status-idle", label: "Draft" };

              const next = building
                ? { label: "Watch the build", href: `/build/${r.id}` }
                : (sourceCount.get(r.id) ?? 0) === 0
                  ? { label: "Add source material", href: `/studio/${r.id}/sources` }
                  : !r.currentVersion
                    ? { label: "Ready to build", href: `/studio/${r.id}/sources` }
                    : !r.published
                      ? { label: "Ready to publish", href: `/studio/${r.id}/publish` }
                      : { label: "Review and improve", href: `/studio/${r.id}/review` };

              return (
                <div className="project" key={r.id}>
                  <Link href={`/studio/${r.id}`} aria-label={r.name}>
                    <Cover
                      seed={r.slug}
                      subject={`${r.name} ${r.tags.join(" ")} ${r.description}`}
                    />
                  </Link>

                  <div style={{ minWidth: 0 }}>
                    <Link href={`/studio/${r.id}`} className="project-name truncate">
                      {r.name}
                    </Link>
                    <p className="project-desc">
                      <span className={`status ${state.cls}`}>{state.label}</span>
                      {r.currentVersion ? ` · v${r.currentVersion}` : ""}
                      {r.totalLessons ? ` · ${plural(r.totalLessons, "lesson")}` : ""}
                      {` · edited ${relativeTime(r.updatedAt.toISOString())}`}
                    </p>
                  </div>

                  <Link href={next.href} className="project-next">
                    {next.label}
                    <ArrowRightIcon size={13} />
                  </Link>

                  <Link href={`/studio/${r.id}`} className="btn btn-sm">
                    Open
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
