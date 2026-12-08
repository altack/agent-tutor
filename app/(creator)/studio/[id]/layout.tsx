import Link from "next/link";
import { notFound } from "next/navigation";
import { count, desc, eq } from "drizzle-orm";
import { ArrowLeftIcon, ArrowSquareOutIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { buildJobs, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { plural } from "@/lib/format";
import { themeOf } from "@/components/course/course-card";
import { CourseGlyph } from "@/components/ui/glyph";
import { CourseArt } from "@/components/ui/course-art";
import { StudioNav, PreviewLink } from "@/components/studio/studio-nav";
import { CommandPalette, PaletteButton } from "@/components/studio/command-palette";
import { StatusBadge, nextStep, type CourseState } from "@/components/studio/status";

export const dynamic = "force-dynamic";

/**
 * The course workspace.
 *
 * One header for the whole course: what it is, what state it is in, and the
 * one action that moves it forward. Tabs below it, so every part of the course
 * is one click from every other and the app sidebar stays the only rail.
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
    db.select({ sources: count() }).from(courseSources).where(eq(courseSources.courseId, id)),
    db.query.buildJobs.findFirst({ where: eq(buildJobs.courseId, id), orderBy: desc(buildJobs.createdAt) }),
  ]);

  const sourceCount = Number(counts?.sources ?? 0);
  const state: CourseState = {
    id: course.id,
    sources: sourceCount,
    version: course.currentVersion,
    published: course.published,
    job: job?.status,
  };
  const next = nextStep(state);

  // Only the cheap blocking checks here. The full review reads the snapshot off
  // disk, which is not worth doing on every page in the section.
  const blocking =
    (sourceCount === 0 ? 1 : 0) + (course.currentVersion ? 0 : 1) + (course.description.trim().length < 40 ? 1 : 0);

  const t = themeOf(course);

  return (
    <div className="pg cs">
      <Link href="/studio" className="cs-back">
        <ArrowLeftIcon size={14} /> Studio
      </Link>

      <header className={`cs-head tone-${t.tone}`}>
        <CourseArt shape={t.shape} className="cs-head-art" />
        <CourseGlyph glyph={t.glyph} size="lg" />
        <div className="cs-head-id">
          <h1>{course.name}</h1>
          <p>
            <StatusBadge state={state} />
            {course.currentVersion ? <span className="cs-mono">v{course.currentVersion}</span> : null}
            {course.totalLessons ? <span>{plural(course.totalLessons, "lesson")}</span> : null}
            <span>{plural(sourceCount, "source")}</span>
          </p>
        </div>
        <div className="cs-head-actions">
          <PaletteButton />
          {course.currentVersion ? <PreviewLink courseId={course.id} /> : null}
          {course.published && next.href.endsWith("/review") ? (
            <Link href={`/courses/${course.slug}`} className="ui-btn primary">
              <ArrowSquareOutIcon size={16} /> View public page
            </Link>
          ) : (
            <Link href={next.href} className="ui-btn primary">
              <next.icon size={16} weight="bold" /> {next.label}
            </Link>
          )}
        </div>
      </header>

      <StudioNav courseId={course.id} sourceCount={sourceCount} lessonCount={course.totalLessons} blocking={blocking} />

      <div className="cs-body">{children}</div>

      <CommandPalette courseId={course.id} />
    </div>
  );
}
