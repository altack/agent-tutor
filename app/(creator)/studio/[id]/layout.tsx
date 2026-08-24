import Link from "next/link";
import { notFound } from "next/navigation";
import { count, desc, eq } from "drizzle-orm";
import { ArrowLeftIcon, ArrowSquareOutIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { buildJobs, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { Cover } from "@/components/ui/cover";
import { StudioNav } from "@/components/studio/studio-nav";
import { CommandPalette } from "@/components/studio/command-palette";

export const dynamic = "force-dynamic";

/**
 * The project shell.
 *
 * One side rail for the whole course, so the current project, its state and the
 * way back are never more than a glance away no matter how deep the page is.
 */
export default async function CourseStudioLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();

  const course = await ownedCourse(id, user.id).catch(() => null);
  if (!course) notFound();

  const [[counts], job] = await Promise.all([
    db
      .select({ sources: count() })
      .from(courseSources)
      .where(eq(courseSources.courseId, id)),
    db.query.buildJobs.findFirst({
      where: eq(buildJobs.courseId, id),
      orderBy: desc(buildJobs.createdAt),
    }),
  ]);

  const sourceCount = Number(counts?.sources ?? 0);

  // Only the cheap blocking checks here. The full review reads the snapshot off
  // disk, which is not worth doing on every page in the section.
  const blocking =
    (sourceCount === 0 ? 1 : 0) +
    (course.currentVersion ? 0 : 1) +
    (course.description.trim().length < 40 ? 1 : 0);

  const building = job?.status === "queued" || job?.status === "running";

  return (
    <div className="studio-shell">
      <aside className="studio-side">
        <Link href="/studio" className="btn btn-quiet btn-sm" style={{ justifySelf: "start" }}>
          <ArrowLeftIcon size={14} />
          Studio
        </Link>

        <div className="studio-project">
          <Cover
            seed={course.slug}
            subject={`${course.name} ${course.tags.join(" ")} ${course.description}`}
          />
          <div className="stack-2">
            <p className="studio-project-name">{course.name}</p>
            <p className="micro">
              <span
                className={`status ${
                  building
                    ? "status-live"
                    : course.published
                      ? "status-live"
                      : "status-idle"
                }`}
              >
                {building
                  ? "Building"
                  : course.published
                    ? "Published"
                    : course.currentVersion
                      ? "Built, not published"
                      : "Draft"}
              </span>
            </p>
            {course.currentVersion && (
              <p className="nano faint mono">v{course.currentVersion}</p>
            )}
          </div>
        </div>

        <StudioNav
          courseId={course.id}
          sourceCount={sourceCount}
          lessonCount={course.totalLessons}
          blocking={blocking}
        />

        {course.published && (
          <Link
            href={`/courses/${course.slug}`}
            className="studio-nav-link"
            style={{ marginTop: "auto" }}
          >
            <ArrowSquareOutIcon size={16} />
            View public page
          </Link>
        )}

        <p className="nano faint" style={{ padding: "0 var(--s3)" }}>
          Press <kbd>ctrl</kbd> <kbd>K</kbd> for actions.
        </p>
      </aside>

      <div className="studio-main">{children}</div>

      <CommandPalette courseId={course.id} />
    </div>
  );
}
