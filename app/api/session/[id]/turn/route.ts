/**
 * The streaming tutor turn (§11.2).
 *
 * The one endpoint that genuinely needs to be a route handler rather than a
 * Server Action — Server Actions return values, they do not stream.
 *
 * Self-hosted `next start` is a long-lived Node process, so a turn may run for
 * minutes with tool calls in it. There is no execution ceiling here; that
 * constraint only exists on managed serverless, and this platform is not on one.
 */
import type { NextRequest } from "next/server";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { SessionNotFoundError, TutorSession } from "@/lib/tutor/session";
import { TurnInputSchema, TurnPlaceSchema } from "@/lib/tutor/events";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// A turn with tool calls in it can outlast any default. Node has no limit; this
// is here so a future move behind a platform that does have one is explicit.
export const maxDuration = 600;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  let session: TutorSession;
  try {
    const learner = await requireUser();
    // 404s if the session is not theirs — ownership is a query predicate.
    session = await TutorSession.load(id, learner.id);
  } catch (err) {
    if (err instanceof UnauthorizedError) return new Response("unauthorized", { status: 401 });
    if (err instanceof SessionNotFoundError) return new Response("not found", { status: 404 });
    throw err;
  }
  // A tab left open on a version the learner has since moved off: its
  // session ended when another visit opened the newer one.
  if (!session.active) return new Response("session ended", { status: 409 });

  const body: unknown = await req.json();
  const parsed = TurnInputSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues }, { status: 400 });
  }
  // Advisory, so a bad value is dropped rather than failing the turn. The
  // session checks the lesson exists in the pinned snapshot before using it.
  const place = TurnPlaceSchema.safeParse(body);

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        // req.signal propagates into the Anthropic stream (§9.1) — if the
        // learner closes the tab we stop paying for tokens immediately.
        for await (const event of session.prompt(
          parsed.data,
          req.signal,
          place.success ? place.data : {},
        )) {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        }
      } catch (err) {
        if (!req.signal.aborted) {
          console.error("[turn] failed", err);
          controller.enqueue(
            encoder.encode(
              `${JSON.stringify({ type: "error", message: String(err) })}\n`,
            ),
          );
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      // Required. Without it some intermediaries buffer the whole response and
      // token streaming silently degrades to a long pause followed by a wall of
      // text. Proxy buffering must also be off at the reverse proxy.
      "X-Content-Type-Options": "nosniff",
      "X-Accel-Buffering": "no",
    },
  });
}
