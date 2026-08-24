import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { HammerIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { loadSnapshot, readLesson } from "@/lib/course/snapshot";
import {
  CurriculumWorkspace,
  type WorkPhase,
} from "@/components/studio/curriculum-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Curriculum · Studio" };

export default async function CurriculumPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const course = await ownedCourse(id, user.id).catch(() => null);
  if (!course) notFound();

  const snapshot = course.currentVersion
    ? await loadSnapshot(course.id, course.currentVersion).catch(() => null)
    : null;

  if (!snapshot) {
    return (
      <>
        <header className="studio-head">
          <div>
            <h1>Curriculum</h1>
            <p className="studio-head-sub">
              The structure of the course, once there is one.
            </p>
          </div>
        </header>

        <div className="empty">
          <h2 className="title-m">Nothing built yet</h2>
          <p className="small dim" style={{ maxWidth: "52ch" }}>
            The curriculum is planned by the builder from your source material.
            Add what you have, then run a build, and the phases and lessons will
            appear here to rearrange.
          </p>
          <Link href={`/studio/${id}/sources`} className="btn btn-primary">
            <HammerIcon size={16} weight="bold" />
            Go to sources
          </Link>
        </div>
      </>
    );
  }

  // Lesson bodies live on disk, one file each, so the character counts that
  // drive the "nearly empty" warning need a read per lesson. Fine here: this
  // page is per-creator and not on any hot path.
  const phases: WorkPhase[] = await Promise.all(
    snapshot.phases.map(async (p) => ({
      id: p.id,
      title: p.title,
      lessons: await Promise.all(
        p.lessons.map(async (l) => {
          const full = await readLesson(snapshot, l.id).catch(() => null);
          return {
            id: l.id,
            title: l.title,
            minutes: l.estimatedMinutes ?? 0,
            objectives: l.objectives ?? [],
            sources: full?.sources ?? l.sources ?? [],
            hasExercise: Boolean(full?.exercise),
            chars: (full?.content ?? "").length,
          };
        }),
      ),
    })),
  );

  const rows = await db.query.courseSources.findMany({
    where: eq(courseSources.courseId, id),
  });
  const sourceNames = Object.fromEntries(rows.map((s) => [s.uri, s.title ?? s.uri]));

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>Curriculum</h1>
          <p className="studio-head-sub">
            Rearrange it here. Because a published version is frozen, changes are
            collected as instructions for the next build rather than applied to
            what learners are reading now.
          </p>
        </div>
        <Link href={`/studio/${id}/preview`} className="btn">
          Preview as a learner
        </Link>
      </header>

      <CurriculumWorkspace
        courseId={course.id}
        phases={phases}
        sourceNames={sourceNames}
        version={course.currentVersion ?? ""}
      />
    </>
  );
}
