/**
 * One lesson's recorded voice-over, as MP3.
 *
 * Recorded by the builder (lib/course/narration.ts) and frozen into the
 * snapshot, so a version's audio never changes: the browser may keep it, but
 * privately, because access is per learner. Access is the figures' rule (see
 * lib/course/access.ts). Byte ranges are served so the player can seek.
 */
import type { NextRequest } from "next/server";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { mayReadVersion } from "@/lib/course/access";
import { parseRange } from "@/lib/course/byte-range";
import { loadSnapshot, readNarration, SnapshotError } from "@/lib/course/snapshot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VERSION = /^\d+\.\d+\.\d+$/;
const LESSON = /^\d{1,5}$/;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ courseId: string; version: string; lessonId: string }> },
) {
  const { courseId, version, lessonId } = await params;
  if (!UUID.test(courseId) || !VERSION.test(version) || !LESSON.test(lessonId)) {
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

  let audio: Uint8Array<ArrayBuffer>;
  try {
    const bytes = await readNarration(await loadSnapshot(courseId, version), Number(lessonId));
    audio = new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength);
  } catch (err) {
    if (err instanceof SnapshotError) return new Response("not found", { status: 404 });
    throw err;
  }

  const headers: Record<string, string> = {
    "Content-Type": "audio/mpeg",
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cache-Control": "private, max-age=86400",
  };
  const size = audio.byteLength;
  const range = parseRange(req.headers.get("range"), size);
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
  }
  if (range) {
    return new Response(audio.subarray(range.start, range.end + 1), {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
        "Content-Length": String(range.end - range.start + 1),
      },
    });
  }
  return new Response(audio, { headers: { ...headers, "Content-Length": String(size) } });
}
