import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import {
  ArrowRightIcon,
  CheckCircleIcon,
  InfoIcon,
  WarningCircleIcon,
  WarningIcon,
} from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { loadSnapshot, readLesson } from "@/lib/course/snapshot";
import { groupFindings, reviewCourse, SEVERITY_LABEL, type Severity } from "@/lib/studio/review";
import { plural } from "@/lib/format";
import { listReviews, loadReview } from "@/lib/course/review-store";
import { AdversarialReview } from "@/components/studio/adversarial-review";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Review · Studio" };

const ICON: Record<Severity, React.ComponentType<{ size?: number; weight?: "fill" }>> = {
  must: WarningCircleIcon,
  should: WarningIcon,
  could: InfoIcon,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ review?: string }>;
}) {
  const { id } = await params;
  const { review: wanted } = await searchParams;
  const user = await requireUser();
  const course = await ownedCourse(id, user.id).catch(() => null);
  if (!course) notFound();

  const manifest = course.currentVersion
    ? await loadSnapshot(course.id, course.currentVersion).catch(() => null)
    : null;

  // The manifest carries summaries; the checks need bodies and exercises, so
  // the lessons are hydrated before reviewing.
  const snapshot = manifest
    ? {
        ...manifest,
        phases: await Promise.all(
          manifest.phases.map(async (p) => ({
            ...p,
            lessons: await Promise.all(
              p.lessons.map(async (l) => (await readLesson(manifest, l.id).catch(() => null)) ?? l),
            ),
          })),
        ),
      }
    : null;

  const sources = await db.query.courseSources.findMany({
    where: eq(courseSources.courseId, id),
  });

  const findings = reviewCourse({
    course,
    snapshot,
    sourceCount: sources.length,
    sourceUris: sources.map((s) => s.uri),
    sourceTitles: new Map(sources.map((s) => [s.uri, s.title ?? s.uri])),
  });

  // The adversarial review: the newest, or one picked from the history. Read
  // only here, behind the owner check above.
  const history = await listReviews(id);
  const pick = wanted && UUID.test(wanted) ? wanted : history[0]?.id;
  const loaded = pick ? await loadReview(id, pick) : null;

  const grouped = groupFindings(findings);
  const blocking = findings.filter((f) => f.severity === "must").length;

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>Review</h1>
          <p className="studio-head-sub">
            Checks run against what is actually in the course. There is no score,
            because a number out of a hundred would imply a scoring model that
            could be explained, and there is not one.
          </p>
        </div>
        <Link
          href={`/studio/${id}/publish`}
          className={blocking > 0 ? "btn" : "btn btn-primary"}
        >
          {blocking > 0 ? "Publishing settings" : "Go to publish"}
          <ArrowRightIcon size={15} weight="bold" />
        </Link>
      </header>

      <AdversarialReview courseId={id} loaded={loaded} history={history} />

      <div className="severity-head rv-structural-head">
        <h2>Structural checks</h2>
      </div>

      {findings.length === 0 ? (
        <div className="empty">
          <CheckCircleIcon size={24} weight="fill" />
          <h2 className="title-m">Nothing flagged</h2>
          <p className="small dim" style={{ maxWidth: "48ch" }}>
            Every check passed. That is not the same as the course being good,
            but there is nothing structurally wrong with it.
          </p>
          <Link href={`/studio/${id}/preview`} className="btn btn-primary">
            Read it as a learner would
          </Link>
        </div>
      ) : (
        <>
          <p className="small dim" style={{ marginBottom: "var(--s5)" }}>
            {blocking > 0
              ? `${plural(blocking, "item")} to fix before this can be published, and ${plural(
                  findings.length - blocking,
                  "other suggestion",
                )}.`
              : `Nothing blocking. ${plural(findings.length, "suggestion")}.`}
          </p>

          {grouped.map(([severity, list]) => {
            const Icon = ICON[severity];
            return (
              <section key={severity}>
                <div className="severity-head">
                  <h2>{SEVERITY_LABEL[severity]}</h2>
                  <span className="num">{list.length}</span>
                </div>
                <div className="issues">
                  {list.map((f) => (
                    <Link key={f.id} href={f.href} className="issue" data-severity={severity}>
                      <Icon size={16} weight="fill" />
                      <span>
                        <span className="issue-title">{f.title}</span>
                        <span className="issue-why">{f.why}</span>
                      </span>
                      <span className="micro" style={{ color: "var(--ink-3)", whiteSpace: "nowrap" }}>
                        {f.action}
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}
    </>
  );
}
