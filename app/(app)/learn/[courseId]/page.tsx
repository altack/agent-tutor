import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses, enrollments } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { TutorSession } from "@/lib/tutor/session";
import { getOrCreateProgress } from "@/lib/progress";
import { exerciseLessonIds } from "@/lib/course/snapshot";
import { SessionShell } from "@/components/session-shell";
import { PLAYER_LAYOUT_COOKIE, parsePlayerLayout } from "@/lib/ui/player-layout";
import { updateNotice } from "@/lib/course/updates";

export const dynamic = "force-dynamic";

/**
 * There is deliberately NO `loading.tsx` beside this file, and adding one back
 * breaks the page.
 *
 * On Next 16.3.2 with Turbopack, a `loading.tsx` on this route leaves the
 * streamed page content unhydrated on a HARD load. The server HTML arrives
 * complete — rail, lesson titles, the lot — React hydrates `<html>` and
 * `<body>`, and then nothing inside `<SessionShell>` ever hydrates. No console
 * error, no dev overlay, no failed chunk. The reading pane sits on its skeleton
 * forever because the effect that fetches the lesson never runs, and every
 * control on the page is inert. Client-side navigation into the route works
 * fine, which is what makes it read as a data problem rather than a rendering
 * one.
 *
 * Reproduced with a three-line `loading.tsx` returning `<p>Loading...</p>`, so
 * it is the convention on this route and not the fallback markup. Reproduced
 * under `next build` + `next start` as well as `next dev`, with the CSP header
 * removed, and on a checkout with none of the exercise work applied.
 *
 * What is lost is the instant loading state on navigation. The player still
 * draws its own skeleton for the lesson body while `fetchLesson` runs, so the
 * real loss is a fallback during a ~150ms server render — a good trade against
 * a session page that never becomes interactive.
 */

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
  const layout = parsePlayerLayout((await cookies()).get(PLAYER_LAYOUT_COOKIE)?.value);
  const [messages, learnerProgress, initialWidget, exercises] = await Promise.all([
    session.recentMessages(50),
    getOrCreateProgress(learner.id, courseId),
    // Remount the last widget the tutor emitted. Without this a refresh empties
    // the lesson pane while the conversation still talks about the widget.
    session.latestWidget(),
    exerciseLessonIds(session.course.dir),
  ]);

  // Pre-warm the cached prefix (§9.3). The learner has opened the page but has
  // not typed: first-turn latency is user-visible and this is the natural quiet
  // moment. Deliberately not awaited, because a slow pre-warm must never delay
  // first paint.
  if (messages.length === 0) void session.prewarm();

  // Shown once after the learner was moved to a newer version of the course.
  const lessonCount = session.course.phases.reduce((n, p) => n + p.lessons.length, 0);
  const update = await updateNotice(session.update, learnerProgress.completedLessons.length, lessonCount);

  return (
    <SessionShell
      sessionId={session.id}
      courseId={courseId}
      courseSlug={course.slug}
      courseName={course.name}
      courseTags={course.tags}
      initialLayout={layout}
      snapshotVersion={session.course.version}
      update={update}
      phases={session.course.phases.map((p) => ({
        id: p.id,
        title: p.title,
        lessons: p.lessons.map((l) => ({
          id: l.id,
          title: l.title,
          minutes: l.estimatedMinutes,
          exercise: exercises.has(l.id),
        })),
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
