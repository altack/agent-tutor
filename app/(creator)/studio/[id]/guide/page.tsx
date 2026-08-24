import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { buildJobs, courseSources } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { loadSnapshot } from "@/lib/course/snapshot";
import { Guide } from "@/components/studio/guide";
import type { SourceRow } from "@/components/studio/source-library";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Guided setup · Studio" };

export default async function GuidePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { id } = await params;
  const { from } = await searchParams;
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

  return (
    <Guide
      courseId={course.id}
      courseName={course.name}
      sources={sources}
      hasBuilt={Boolean(course.currentVersion)}
      building={job?.status === "queued" || job?.status === "running"}
      from={from}
    />
  );
}
