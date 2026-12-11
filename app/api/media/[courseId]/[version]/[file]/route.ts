/**
 * One picture from a course's sources, as a lesson shows it.
 *
 * Frozen into the snapshot by the builder (`media/{hash}.webp`), so a file
 * never changes under its name: the browser may keep it for long, but
 * privately, because access is per learner. Access is the figures' rule (see
 * lib/course/access.ts).
 */
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { mayReadVersion } from "@/lib/course/access";
import { loadSnapshot, MEDIA_FILE, readMedia, SnapshotError } from "@/lib/course/snapshot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VERSION = /^\d+\.\d+\.\d+$/;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ courseId: string; version: string; file: string }> },
) {
  const { courseId, version, file } = await params;
  if (!UUID.test(courseId) || !VERSION.test(version) || !MEDIA_FILE.test(file)) {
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

  let bytes: Buffer;
  try {
    bytes = await readMedia(await loadSnapshot(courseId, version), file);
  } catch (err) {
    if (err instanceof SnapshotError) return new Response("not found", { status: 404 });
    throw err;
  }

  return new Response(new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength), {
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(bytes.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      // The name is the content's hash and the version is immutable.
      "Cache-Control": "private, max-age=604800, immutable",
    },
  });
}
