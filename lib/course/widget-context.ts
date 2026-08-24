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
import { findLesson } from "@/lib/course/snapshot";
import type { CourseSnapshot } from "@/lib/course/types";

export function buildWidgetContext(
  snapshot: CourseSnapshot,
  currentLesson: number,
  contextKeys: unknown,
): Record<string, unknown> {
  const keys = Array.isArray(contextKeys) ? (contextKeys as string[]) : [];
  const lesson = findLesson(snapshot, currentLesson);
  const available: Record<string, unknown> = {
    courseName: snapshot.metadata.name,
    lessonTitle: lesson?.lesson.title ?? snapshot.metadata.name,
    lessonId: currentLesson,
    phaseTitle: lesson?.phase.title ?? "",
  };
  return Object.fromEntries(
    keys.filter((k) => k in available).map((k) => [k, available[k]]),
  );
}
