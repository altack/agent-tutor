/**
 * A review's full audit trail, as a file: the review row, every event with
 * its hashes, and the result of verifying the chain at download time. Anyone
 * holding the file can re-run the verification (lib/course/review-log.ts) and
 * compare head hashes with the database.
 *
 * The course's owner only, like the rest of Studio: a review is for the
 * people who made the course, never for learners.
 */
import type { NextRequest } from "next/server";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { loadReview } from "@/lib/course/review-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ courseId: string; reviewId: string }> },
) {
  const { courseId, reviewId } = await params;
  if (!UUID.test(courseId) || !UUID.test(reviewId)) return new Response("not found", { status: 404 });

  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (err) {
    if (err instanceof UnauthorizedError) return new Response("unauthorized", { status: 401 });
    throw err;
  }
  if (!(await ownedCourse(courseId, userId).catch(() => null))) return new Response("not found", { status: 404 });

  const loaded = await loadReview(courseId, reviewId);
  if (!loaded) return new Response("not found", { status: 404 });

  const body = JSON.stringify(
    {
      format: "agent-tutor/course-review@1",
      hashing: "sha256(prevHash + '\\n' + canonical JSON of {reviewId, seq, at, actor, kind, lessonId, findingId, payload}), keys sorted; the first prevHash is 64 zeros",
      verifiedAt: new Date().toISOString(),
      verification: loaded.check,
      review: loaded.review,
      events: loaded.events,
    },
    null,
    2,
  );
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="review-${reviewId}.json"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
