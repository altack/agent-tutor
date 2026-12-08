/**
 * One figure page, served to a sandboxed iframe.
 *
 * Figures are built ahead of time by the builder: interactive diagrams, as
 * standalone pages of SVG plus their own inline script (older versions hold
 * isometric figures made with the Anatomy skill, served the same way). That
 * script is model-authored, from creator-supplied material, frozen into the
 * snapshot — so it is never mounted in the app's own document. It runs here,
 * in a page whose headers make it harmless wherever it is opened:
 *
 *   - CSP `sandbox allow-scripts`: an opaque origin even when the URL is opened
 *     directly rather than framed. No cookies, no storage, no same-origin
 *     reach into the app, no top-level navigation, no forms, no popups.
 *   - `default-src 'none'` with only inline script and style, plus data: and
 *     blob: images: no network at all, so nothing leaves.
 *   - `frame-ancestors 'self'`: only this app may frame it.
 *
 * The iframe in components/figure-frame.tsx carries `sandbox="allow-scripts"`
 * as well; the header is the half that holds when someone skips the frame.
 *
 * Access mirrors `fetchLesson`: an enrolled learner may read the version their
 * session is pinned to or the published one; the course's creator may read any
 * version, for Studio previews.
 */
import type { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { db } from "@/lib/db";
import { enrollments, sessions } from "@/lib/db/schema";
import { ownedCourse, publishedVersion } from "@/lib/course/owner";
import { loadSnapshot, readFigure, SnapshotError } from "@/lib/course/snapshot";
import { embed, FIGURE_CSP } from "@/lib/course/figure-page";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VERSION = /^\d+\.\d+\.\d+$/;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ courseId: string; version: string; figureId: string }> },
) {
  const { courseId, version, figureId } = await params;
  if (!UUID.test(courseId) || !VERSION.test(version)) {
    return new Response("not found", { status: 404 });
  }

  let userId: string;
  try {
    userId = (await requireUser()).id;
  } catch (err) {
    if (err instanceof UnauthorizedError) return new Response("unauthorized", { status: 401 });
    throw err;
  }

  if (!(await mayRead(userId, courseId, version))) {
    return new Response("not found", { status: 404 });
  }

  const theme = req.nextUrl.searchParams.get("theme") === "light" ? "light" : "dark";
  let html: string;
  try {
    html = await readFigure(await loadSnapshot(courseId, version), figureId, theme);
  } catch (err) {
    if (err instanceof SnapshotError) return new Response("not found", { status: 404 });
    throw err;
  }

  return new Response(embed(html), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": FIGURE_CSP,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
      // Versions are immutable, but access is per user: private only.
      "Cache-Control": "private, max-age=86400",
    },
  });
}

async function mayRead(userId: string, courseId: string, version: string): Promise<boolean> {
  if (await ownedCourse(courseId, userId).catch(() => null)) return true;

  const enrolled = await db.query.enrollments.findFirst({
    where: and(
      eq(enrollments.learnerId, userId),
      eq(enrollments.courseId, courseId),
      eq(enrollments.status, "active"),
    ),
  });
  if (!enrolled) return false;

  const active = await db.query.sessions.findFirst({
    where: and(
      eq(sessions.learnerId, userId),
      eq(sessions.courseId, courseId),
      eq(sessions.status, "active"),
    ),
  });
  return version === active?.snapshotVersion || version === (await publishedVersion(courseId));
}
