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
import { PlanArt } from "@/components/marketing/art";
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
      <section className="cs-empty tone-lav">
        <div className="cs-empty-art">
          <PlanArt />
        </div>
        <div>
          <h2>No curriculum yet</h2>
          <p>
            The builder plans it from your source material. Add what you have and run a build, and the parts and
            lessons appear here to rearrange.
          </p>
          <Link href={`/studio/${id}/sources`} className="ui-btn primary lg">
            <HammerIcon size={16} weight="bold" /> Go to sources
          </Link>
        </div>
      </section>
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
    <CurriculumWorkspace
      courseId={course.id}
      phases={phases}
      sourceNames={sourceNames}
      version={course.currentVersion ?? ""}
    />
  );
}
