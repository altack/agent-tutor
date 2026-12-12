/**
 * Stream consumer (§10.5). No WebSocket, no client library — `fetch` against
 * the route handler and read the body as newline-delimited JSON.
 *
 * Losing the stream loses only the in-flight turn, not the session: history
 * lives in Postgres. On reconnect the client refetches recent messages and
 * carries on. There is no replay buffer and no sync protocol to get wrong.
 */
import type { TurnInput, TurnPlace, TutorEvent } from "@/lib/tutor/events";

/** A turn the server refused; `status` says why (409: the session has ended). */
export class TurnError extends Error {
  constructor(public status: number) {
    super(`Turn failed: ${status}`);
    this.name = "TurnError";
  }
}

export async function* sendTurn(
  sessionId: string,
  input: TurnInput,
  signal: AbortSignal,
  place: TurnPlace = {},
): AsyncGenerator<TutorEvent> {
  const res = await fetch(`/api/session/${sessionId}/turn`, {
    method: "POST",
    body: JSON.stringify({ ...input, ...place }),
    headers: { "Content-Type": "application/json" },
    signal,
  });

  if (!res.ok || !res.body) throw new TurnError(res.status);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;

    let idx: number;
    while ((idx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line) yield JSON.parse(line) as TutorEvent;
    }
  }

  // A final event with no trailing newline would otherwise be dropped.
  const tail = buffer.trim();
  if (tail) yield JSON.parse(tail) as TutorEvent;
}
