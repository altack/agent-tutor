/**
 * The read-only slice a widget may pull across the host bridge.
 *
 * Three callers now share it and they must not drift: the tutor's live
 * `emitWidget`, rehydration of that widget on page load, and the publish-time
 * widgets a course ships in its snapshot. If any of them built the context
 * separately, the same widget would see different values depending on how it
 * got onto the page.
 *
 * Only declared keys are exposed, and everything here is already visible to the
 * learner it belongs to — no tokens, no identifiers beyond the session's own.
 * It lives here rather than in `lib/tutor/tools.ts` so that reading a lesson
 * does not drag the whole tool graph — the Anthropic client, the grader, the
 * progress writer — in behind it.
 */
import { findLesson, readLesson } from "@/lib/course/snapshot";
import type { CourseSnapshot } from "@/lib/course/types";

/** Keys that cost a lesson-body read, so they are only resolved when asked for. */
const EXERCISE_KEYS = new Set(["exerciseId", "exerciseTitle"]);

export async function buildWidgetContext(
  snapshot: CourseSnapshot,
  currentLesson: number,
  contextKeys: unknown,
): Promise<Record<string, unknown>> {
  const keys = Array.isArray(contextKeys) ? (contextKeys as string[]) : [];
  const lesson = findLesson(snapshot, currentLesson);
  const available: Record<string, unknown> = {
    courseName: snapshot.metadata.name,
    lessonTitle: lesson?.lesson.title ?? snapshot.metadata.name,
    lessonId: currentLesson,
    phaseTitle: lesson?.phase.title ?? "",
  };

  // The exercise is not in the manifest — `loadSnapshot` leaves lesson bodies on
  // disk on purpose — so it costs a file read. Only pay for it when a widget
  // actually asked, which is the case where it is mounting into the exercise
  // panel and needs to know what it is asking about.
  if (keys.some((k) => EXERCISE_KEYS.has(k))) {
    const body = await readLesson(snapshot, currentLesson).catch(() => null);
    available.exerciseId = body?.exercise?.id ?? null;
    available.exerciseTitle = body?.exercise?.title ?? null;
  }

  return Object.fromEntries(
    keys.filter((k) => k in available).map((k) => [k, available[k]]),
  );
}
