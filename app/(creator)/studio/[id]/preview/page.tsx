import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { HammerIcon } from "@phosphor-icons/react/dist/ssr";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { loadSnapshot } from "@/lib/course/snapshot";
import { previewLesson } from "@/app/actions/studio";
import { LearnerPreview } from "@/components/studio/learner-preview";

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
      <>
        <header className="studio-head">
          <div>
            <h1>Preview</h1>
            <p className="studio-head-sub">Read the course the way a learner will.</p>
          </div>
        </header>
        <div className="empty">
          <h2 className="title-m">Nothing to preview</h2>
          <p className="small dim" style={{ maxWidth: "50ch" }}>
            There are no lessons until the course has been built at least once.
          </p>
          <Link href={`/studio/${id}/sources`} className="btn btn-primary">
            <HammerIcon size={16} weight="bold" />
            Go to sources
          </Link>
        </div>
      </>
    );
  }

  const lessons = snapshot.phases.flatMap((p) =>
    p.lessons.map((l) => ({ id: l.id, title: l.title, phaseTitle: p.title })),
  );

  const first = lessons[0]
    ? await previewLesson(course.id, lessons[0].id).catch(() => null)
    : null;

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>Preview</h1>
          <p className="studio-head-sub">
            Rendered by the learner&apos;s own components, so what you see here is
            what they get. The tutor is not attached in preview.
          </p>
        </div>
        <Link href={`/studio/${id}/curriculum`} className="btn">
          Back to curriculum
        </Link>
      </header>

      <LearnerPreview courseId={course.id} lessons={lessons} initial={first} />
    </>
  );
}
