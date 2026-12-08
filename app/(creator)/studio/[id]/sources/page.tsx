import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { ShieldCheckIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { buildJobs, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { loadSnapshot } from "@/lib/course/snapshot";
import { BUILDER_LIMITS } from "@/lib/sandbox";
import { SourceLibrary, type SourceRow } from "@/components/studio/source-library";
import { BuildPanel } from "@/components/studio/build-panel";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Sources · Studio" };

export default async function SourcesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const course = await ownedCourse(id, user.id).catch(() => null);
  if (!course) notFound();

  const [rows, job, snapshot] = await Promise.all([
    db.query.courseSources.findMany({
      where: eq(courseSources.courseId, id),
      orderBy: desc(courseSources.addedAt),
    }),
    db.query.buildJobs.findFirst({
      where: eq(buildJobs.courseId, id),
      orderBy: desc(buildJobs.createdAt),
    }),
    course.currentVersion
      ? loadSnapshot(course.id, course.currentVersion).catch(() => null)
      : null,
  ]);

  // Which sources any lesson actually cites. This is the honest half of
  // traceability: it comes from what the builder recorded, not from what was
  // uploaded.
  const used = new Set(
    snapshot?.phases.flatMap((p) => p.lessons.flatMap((l) => l.sources ?? [])) ?? [],
  );

  const sources: SourceRow[] = rows.map((s) => ({
    id: s.id,
    title: s.title,
    uri: s.uri,
    type: s.type,
    addedAt: s.addedAt.toISOString(),
    used: used.has(s.uri),
    builtYet: Boolean(snapshot),
  }));

  const building = job?.status === "queued" || job?.status === "running";

  return (
    <>
      <div className="cs-intro">
        <div>
          <h2>Source material</h2>
          <p>
            Everything the course can be taught from. Lessons are written only from what is here, which is what stops
            a course confidently teaching something that is not true.
          </p>
        </div>
      </div>

      <div className="cs-split">
        <SourceLibrary courseId={course.id} sources={sources} />

        <aside className="cs-aside">
          <BuildPanel
            courseId={course.id}
            hasSources={sources.length > 0}
            building={building}
            builtVersion={course.currentVersion}
          />

          <section className="cs-panel muted" aria-labelledby="src-wall">
            <div className="cs-panel-head">
              <h3 id="src-wall">
                <ShieldCheckIcon size={15} weight="fill" className="cs-h-icon" /> Where the build runs
              </h3>
            </div>
            <p className="cs-panel-note">
              Your material meets the builder in a sandbox with a hardware boundary and a short list of allowed
              hosts, and nowhere else.
            </p>
            <dl className="cs-facts">
              <div>
                <dt>Memory</dt>
                <dd className="cs-mono">{BUILDER_LIMITS.memoryMib} MiB</dd>
              </div>
              <div>
                <dt>CPU</dt>
                <dd className="cs-mono">{BUILDER_LIMITS.cpus}</dd>
              </div>
              <div>
                <dt>Time limit</dt>
                <dd className="cs-mono">{BUILDER_LIMITS.maxTimeoutMs / 60_000} min</dd>
              </div>
              <div className="cs-facts-wrap">
                <dt>Network</dt>
                <dd className="cs-mono">{BUILDER_LIMITS.defaultEgress.join(", ")}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </>
  );
}
