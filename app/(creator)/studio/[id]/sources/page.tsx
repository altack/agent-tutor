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
      <header className="studio-head">
        <div>
          <h1>Source material</h1>
          <p className="studio-head-sub">
            Everything the course can be taught from. Lessons are written only
            from what is on this page, which is what stops a course confidently
            teaching something that is not true.
          </p>
        </div>
      </header>

      <div className="editor">
        <div className="editor-canvas" style={{ maxWidth: 660 }}>
          <SourceLibrary courseId={course.id} sources={sources} />
        </div>

        <aside className="inspector">
          <div className="inspector-group">
            <h3>Build</h3>
            <BuildPanel
              courseId={course.id}
              hasSources={sources.length > 0}
              building={building}
              builtVersion={course.currentVersion}
            />
          </div>

          <div className="inspector-group">
            <h3>Where the build runs</h3>
            <p className="micro faint">
              <ShieldCheckIcon
                size={14}
                style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }}
              />
              Untrusted creator input meets broad authority here and nowhere
              else, so the builder runs behind a hardware boundary with an
              egress allowlist.
            </p>
            <dl className="spec" style={{ borderTop: 0 }}>
              <div className="spec-row" style={{ paddingTop: 0 }}>
                <dt>Memory</dt>
                <dd className="mono">{BUILDER_LIMITS.memoryMib} MiB</dd>
              </div>
              <div className="spec-row">
                <dt>CPU</dt>
                <dd className="mono">{BUILDER_LIMITS.cpus}</dd>
              </div>
              <div className="spec-row">
                <dt>Time limit</dt>
                <dd className="mono">{BUILDER_LIMITS.maxTimeoutMs / 60_000} min</dd>
              </div>
              <div className="spec-row">
                <dt>Network</dt>
                <dd className="mono" style={{ fontSize: "var(--fs-nano)" }}>
                  {BUILDER_LIMITS.defaultEgress.join(", ")}
                </dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </>
  );
}
