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
 * version of their own course.
 */
import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { mayReadVersion } from "@/lib/course/access";
import { loadSnapshot, readFigure, SnapshotError } from "@/lib/course/snapshot";
import { embed, FIGURE_CSP } from "@/lib/course/figure-page";
import { rebaseFigure } from "@/lib/course/figure-base";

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

  if (!(await mayReadVersion(userId, courseId, version))) {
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

  // Revalidated, not kept for a day: the version is immutable but the base
  // sheet served with it is not (rebaseFigure), and a fix to it has to reach a
  // browser that already holds the figure. An unchanged page costs a 304.
  const page = embed(rebaseFigure(html));
  const etag = `"${createHash("sha1").update(page).digest("base64url")}"`;
  if (req.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "private, no-cache" } });
  }

  return new Response(page, {
    headers: {
      ETag: etag,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": FIGURE_CSP,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
      // Per user, so private; revalidated each time (see the ETag above).
      "Cache-Control": "private, no-cache",
    },
  });
}
