import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses, enrollments } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { TutorSession } from "@/lib/tutor/session";
import { getOrCreateProgress } from "@/lib/progress";
import { SessionShell } from "@/components/session-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Session" };

/**
 * The session page. Next renders the frame as a server component and hands off
 * to one client island; only the lesson pane runs Arrow.
 */
export default async function LearnPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = await params;
  const learner = await requireUser();

  const course = await db.query.courses.findFirst({ where: eq(courses.id, courseId) });
  if (!course) notFound();

  let enrolled = await db.query.enrollments.findFirst({
    where: and(
      eq(enrollments.learnerId, learner.id),
      eq(enrollments.courseId, courseId),
      eq(enrollments.status, "active"),
    ),
  });

  // You can always learn a course you built. Without this, a creator who just
  // watched their own build finish has no way into it, because enrolment goes
  // through the published listing.
  if (!enrolled && course.creatorId === learner.id && course.currentVersion) {
    const [row] = await db
      .insert(enrollments)
      .values({ learnerId: learner.id, courseId })
      .onConflictDoUpdate({
        target: [enrollments.learnerId, enrollments.courseId],
        set: { status: "active" },
      })
      .returning();
    enrolled = row;
  }

  if (!enrolled) notFound();

  const session = await TutorSession.open(learner.id, courseId);
  const [messages, learnerProgress, initialWidget] = await Promise.all([
    session.recentMessages(50),
    getOrCreateProgress(learner.id, courseId),
    // Remount the last widget the tutor emitted. Without this a refresh empties
    // the lesson pane while the conversation still talks about the widget.
    session.latestWidget(),
  ]);

  // Pre-warm the cached prefix (§9.3). The learner has opened the page but has
  // not typed: first-turn latency is user-visible and this is the natural quiet
  // moment. Deliberately not awaited, because a slow pre-warm must never delay
  // first paint.
  if (messages.length === 0) void session.prewarm();

  return (
    <SessionShell
      sessionId={session.id}
      courseId={courseId}
      courseSlug={course.slug}
      courseName={course.name}
      snapshotVersion={session.course.version}
      phases={session.course.phases.map((p) => ({
        id: p.id,
        title: p.title,
        lessons: p.lessons.map((l) => ({ id: l.id, title: l.title })),
      }))}
      commands={Object.entries(session.course.agentConfig.commands).map(
        ([name, description]) => ({ name, description }),
      )}
      initialMessages={messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
      }))}
      initialWidget={initialWidget}
      initialNotes={learnerProgress.notes}
      initialProgress={{
        currentLesson: learnerProgress.currentLesson,
        currentPhase: learnerProgress.currentPhase,
        completedLessons: learnerProgress.completedLessons,
        runningExample: learnerProgress.runningExample,
      }}
    />
  );
}
