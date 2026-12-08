import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import {
  ArrowRightIcon,
  InfoIcon,
  SealCheckIcon,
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
      <div className="cs-intro">
        <div>
          <h2>Review</h2>
          <p>
            Checks against what is actually in the course, then the adversarial review of every lesson. No score: a
            number out of a hundred would imply a scoring model that could be explained, and there is not one.
          </p>
        </div>
        <div className="cs-intro-actions">
          <Link href={`/studio/${id}/publish`} className={blocking > 0 ? "ui-btn outline" : "ui-btn primary"}>
            {blocking > 0 ? "Publishing settings" : "Go to publish"} <ArrowRightIcon size={15} weight="bold" />
          </Link>
        </div>
      </div>

      <section className="cr-gate" data-state={blocking > 0 ? "blocked" : findings.length ? "ok" : "clear"} aria-labelledby="cr-gate-h">
        <div className="cr-gate-head">
          <span className="cr-gate-icon">
            {blocking > 0 ? <WarningCircleIcon size={22} weight="fill" /> : <SealCheckIcon size={22} weight="fill" />}
          </span>
          <div>
            <h3 id="cr-gate-h">
              {blocking > 0 ? `${plural(blocking, "thing")} to fix before publishing` : "Ready to publish"}
            </h3>
            <p>
              {findings.length === 0
                ? "Every publishing check passed. That is not the same as the course being good, but nothing is structurally wrong."
                : blocking > 0
                  ? `Plus ${plural(findings.length - blocking, "suggestion")}. Each one links to where it is fixed.`
                  : `Nothing blocking. ${plural(findings.length, "suggestion")} worth a look.`}
            </p>
          </div>
          {findings.length === 0 ? (
            <Link href={`/studio/${id}/preview`} className="ui-btn outline sm">
              Read it as a learner
            </Link>
          ) : null}
        </div>

        {grouped.map(([severity, list]) => {
          const Icon = ICON[severity];
          return (
            <div key={severity} className="cr-group">
              <p className="cr-group-head">
                {SEVERITY_LABEL[severity]} <span>{list.length}</span>
              </p>
              <ul className="cr-issues">
                {list.map((f) => (
                  <li key={f.id}>
                    <Link href={f.href} className="cr-issue" data-severity={severity}>
                      <Icon size={16} weight="fill" />
                      <span>
                        <b>{f.title}</b>
                        <small>{f.why}</small>
                      </span>
                      <span className="cr-issue-action">
                        {f.action} <ArrowRightIcon size={12} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      <AdversarialReview courseId={id} loaded={loaded} history={history} />
    </>
  );
}
