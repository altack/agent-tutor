import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { HammerIcon } from "@phosphor-icons/react/dist/ssr";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { loadSnapshot } from "@/lib/course/snapshot";
import { previewLesson } from "@/app/actions/studio";
import { LearnerPreview } from "@/components/studio/learner-preview";
import { themeOf } from "@/components/course/course-card";
import { TeachArt } from "@/components/marketing/art";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Preview · Studio" };

export default async function PreviewPage({ params }: { params: Promise<{ id: string }> }) {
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
          <TeachArt />
        </div>
        <div>
          <h2>Nothing to preview yet</h2>
          <p>There are no lessons until the course has been built at least once.</p>
          <Link href={`/studio/${id}/sources`} className="ui-btn primary lg">
            <HammerIcon size={16} weight="bold" /> Go to sources
          </Link>
        </div>
      </section>
    );
  }

  const lessons = snapshot.phases.flatMap((p) =>
    p.lessons.map((l) => ({ id: l.id, title: l.title, phaseTitle: p.title })),
  );

  const first = lessons[0]
    ? await previewLesson(course.id, lessons[0].id).catch(() => null)
    : null;

  const t = themeOf(course);
  return <LearnerPreview courseId={course.id} lessons={lessons} initial={first} shape={t.shape} tone={t.tone} />;
}
