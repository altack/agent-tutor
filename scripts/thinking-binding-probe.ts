/**
 * Does a tutor session replay its history exactly as it was sent?
 *
 * On Opus 5.5 a thinking block is valid only alongside the conversation that
 * produced it. With `prefix_mismatch_behavior` unset the API may reject an
 * edited history or quietly let it through, so a live turn proves nothing
 * either way. This asks for enforcement ("error") and sends the request the
 * tutor's next turn would send, twice:
 *
 *   replay  history as `replayHistory` builds it now: must be accepted
 *   control the old replay, state messages dropped: should be rejected
 *
 * A control that is accepted means the session holds no thinking block the
 * check covers (no Opus 5.5 turns yet), and the replay result proves nothing.
 *
 *   pnpm tsx --env-file-if-exists=.env scripts/thinking-binding-probe.ts <sessionId>
 *
 * Two small requests against the session's model; nothing is written.
 */
import Anthropic from "@anthropic-ai/sdk";
import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { sessionMessages, sessions } from "@/lib/db/schema";
import { loadSnapshot } from "@/lib/course/snapshot";
import { buildCourseLayer } from "@/lib/tutor/prompt";
import { replayHistory, stateParam, systemBlocks, withCacheBreakpoints } from "@/lib/tutor/cache";
import { TUTOR_TOOLS } from "@/lib/tutor/tools";

const BETA = "thinking-binding-controls-2026-08-01";

async function main() {
  const sessionId = process.argv[2];
  if (!sessionId) throw new Error("usage: thinking-binding-probe.ts <sessionId>");

  const session = await db.query.sessions.findFirst({ where: eq(sessions.id, sessionId) });
  if (!session) throw new Error(`no session ${sessionId}`);
  const rows = await db.query.sessionMessages.findMany({
    where: eq(sessionMessages.sessionId, sessionId),
    orderBy: asc(sessionMessages.seq),
  });
  const snapshot = await loadSnapshot(session.courseId, session.snapshotVersion);
  const system = systemBlocks(buildCourseLayer(snapshot));
  const thinkingBlocks = rows
    .filter((r) => r.role === "assistant" && Array.isArray(r.content))
    .flatMap((r) => r.content as { type: string }[])
    .filter((b) => b.type === "thinking" || b.type === "redacted_thinking").length;
  console.log(`session ${sessionId}: ${session.model}, ${rows.length} rows, ${thinkingBlocks} thinking blocks`);

  // What the next turn appends: the learner's message, then its state.
  const next: Anthropic.MessageParam[] = [
    { role: "user", content: "(probe) Which lesson am I on?" },
    stateParam(session.model, "Probe: state for a turn that is never sent to a learner."),
  ];
  const old = rows
    .filter((r) => r.role !== "system")
    .map((r) => ({ role: r.role as "user" | "assistant", content: r.content as Anthropic.MessageParam["content"] }));

  const anthropic = new Anthropic();
  for (const [label, history] of [
    ["replay", replayHistory(rows, session.model)],
    ["control", old],
  ] as const) {
    try {
      const res = await anthropic.beta.messages.create({
        model: session.model,
        max_tokens: 2_000,
        betas: [BETA],
        output_config: { effort: "low" },
        thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "error" } },
        system,
        tools: TUTOR_TOOLS,
        messages: withCacheBreakpoints([...history, ...next]),
      } as unknown as Anthropic.Beta.MessageCreateParamsNonStreaming);
      const t = (res as unknown as { input_transformations?: unknown[] }).input_transformations ?? [];
      console.log(`${label}: accepted (stop ${res.stop_reason}; input_transformations ${JSON.stringify(t)})`);
    } catch (err) {
      if (!(err instanceof Anthropic.APIError)) throw err;
      console.log(`${label}: rejected ${err.status}: ${err.message.slice(0, 400)}`);
    }
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
