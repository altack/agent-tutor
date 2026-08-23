import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses, enrollments } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { TutorSession } from "@/lib/tutor/session";
import { getOrCreateProgress } from "@/lib/progress";
import { SessionShell } from "@/components/session-shell";

export const dynamic = "force-dynamic";

/**
 * Three panels. Next renders the frame as a server component and hands off to
 * one client island. Only the lesson pane is Arrow; the rail and chat are
 * ordinary React.
 */
export default async function LearnPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = await params;
  const learner = await requireUser();

  const enrolled = await db.query.enrollments.findFirst({
    where: and(
      eq(enrollments.learnerId, learner.id),
      eq(enrollments.courseId, courseId),
      eq(enrollments.status, "active"),
    ),
  });
  if (!enrolled) notFound();

  const course = await db.query.courses.findFirst({
    where: eq(courses.id, courseId),
  });
  if (!course) notFound();

  const session = await TutorSession.open(learner.id, courseId);
  const [messages, learnerProgress, initialWidget] = await Promise.all([
    session.recentMessages(50),
    getOrCreateProgress(learner.id, courseId),
    // Remount the last widget the tutor emitted. Without this a refresh empties
    // the lesson pane while the conversation still talks about the widget.
    session.latestWidget(),
  ]);

  // Pre-warm the cached prefix (§9.3). The learner has opened the page but has
  // not typed: first-turn latency is user-visible, the prefix is ~46.7k tokens,
  // and this is the natural quiet moment before traffic. Deliberately not
  // awaited — a slow pre-warm must never delay first paint.
  if (messages.length === 0) void session.prewarm();

  return (
    <SessionShell
      sessionId={session.id}
      courseId={courseId}
      courseName={course.name}
      snapshotVersion={session.course.version}
      phases={session.course.phases.map((p) => ({
        id: p.id,
        title: p.title,
        lessons: p.lessons.map((l) => ({ id: l.id, title: l.title })),
      }))}
      commands={Object.keys(session.course.agentConfig.commands)}
      initialMessages={messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
      }))}
      initialWidget={initialWidget}
      initialProgress={{
        currentLesson: learnerProgress.currentLesson,
        currentPhase: learnerProgress.currentPhase,
        completedLessons: learnerProgress.completedLessons,
        runningExample: learnerProgress.runningExample,
      }}
    />
  );
}
