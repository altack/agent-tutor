/**
 * TutorSession — the agent loop (§9.1).
 *
 * One session per active learner+course pair. It owns the conversation, the
 * Claude calls, and the progress writes, and it holds NO durable state in
 * memory: every field can be rebuilt from Postgres, so any Next instance can
 * serve any session and a restart costs nothing but a reload.
 *
 * Four things are load-bearing and easy to lose in a refactor:
 *
 *  1. History is read from Postgres, not held in memory. A learner who
 *     reconnects onto a different instance must get a byte-identical
 *     `messages` array or the prompt cache misses.
 *  2. All tool results go back in ONE user message. Splitting them across
 *     messages silently degrades Claude's parallel tool use — and dropping one
 *     entirely 400s the next request.
 *  3. `stop_reason` is checked before content is read. A hostile paste can
 *     return `refusal` with HTTP 200; unhandled, that looks like the tutor
 *     silently returning nothing.
 *  4. `req.signal` is threaded into the Claude stream. A learner closing the
 *     tab should stop the tokens we are paying for.
 */
import Anthropic from "@anthropic-ai/sdk";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { sessions, sessionMessages } from "@/lib/db/schema";
import type { Session } from "@/lib/db/schema";
import { findLesson, loadSnapshot } from "@/lib/course/snapshot";
import { publishedVersion } from "@/lib/course/owner";
import type { CourseSnapshot } from "@/lib/course/types";
import { getOrCreateProgress, noteSessionStart } from "@/lib/progress";
import { recordTurnUsage, track } from "@/lib/analytics";
import { graderSandbox } from "@/lib/sandbox";
import { buildCourseLayer } from "./prompt";
import { recipesStale } from "./recipes";
import {
  MIN_CACHEABLE_PREFIX_TOKENS,
  replayHistory,
  stateParam,
  stateText,
  summarizeUsage,
  systemBlocks,
  withCacheBreakpoints,
} from "./cache";
import {
  TUTOR_TOOLS,
  buildWidgetContext,
  runTool,
  type ToolContext,
} from "./tools";
import {
  renderTurnInput,
  type TurnInput,
  type TurnPlace,
  type TutorEvent,
} from "./events";

const anthropic = new Anthropic(); // ANTHROPIC_API_KEY

const MAX_TOOL_ITERATIONS = 12;

/**
 * What the API does with a thinking block whose conversation changed.
 *
 * The history is append-only, so inside a session nothing ever mismatches.
 * A release does: adding or rewording a tool edits `tools`, which every stored
 * session's earlier thinking was produced under, and with this unset Opus 5.5
 * may answer that session's next turn with a 400. "drop_block" discards the
 * stale blocks once and carries on (the model thinks again where they were).
 * Each drop is logged, so an accidental history edit still shows up;
 * scripts/thinking-binding-probe.ts checks replay exactness with "error".
 */
const THINKING_BINDING_BETA = "thinking-binding-controls-2026-08-01";
const THINKING = {
  type: "adaptive",
  block_binding: { prefix_mismatch_behavior: "drop_block" },
} as const;

/** One line per response that dropped thinking, with why. */
function logDroppedThinking(sessionId: string, message: unknown): void {
  const entries =
    (message as { input_transformations?: { type?: string; reason?: string }[] }).input_transformations ?? [];
  const dropped = entries.filter((e) => e.type === "thinking_dropped");
  if (dropped.length === 0) return;
  const reasons = [...new Set(dropped.map((e) => e.reason ?? "unknown"))].join(", ");
  console.warn(`[tutor] session ${sessionId}: dropped ${dropped.length} thinking block(s) (${reasons})`);
}

export class SessionNotFoundError extends Error {}

export class TutorSession {
  private constructor(
    private readonly row: Session,
    private readonly snapshot: CourseSnapshot,
    /**
     * Layer 2, built once per session. Rebuilding it per turn risks a
     * whitespace difference somewhere in 46k tokens, and a single changed byte
     * ahead of the history costs the whole prefix.
     */
    private readonly courseLayer: string,
  ) {}

  get id(): string {
    return this.row.id;
  }
  get courseId(): string {
    return this.row.courseId;
  }
  get learnerId(): string {
    return this.row.learnerId;
  }
  get model(): string {
    return this.row.model;
  }
  get course(): CourseSnapshot {
    return this.snapshot;
  }

  /** Create a new session, or resume the learner's existing active one. */
  static async open(learnerId: string, courseId: string): Promise<TutorSession> {
    const existing = await db.query.sessions.findFirst({
      where: and(
        eq(sessions.learnerId, learnerId),
        eq(sessions.courseId, courseId),
        eq(sessions.status, "active"),
      ),
    });

    if (existing) {
      // Resume against the SAME snapshot version and SAME model the session
      // started with. Both are pinned on the row; re-resolving "current" here
      // would swap layer 2 under the learner mid-course.
      const snapshot = await loadSnapshot(courseId, existing.snapshotVersion);
      return new TutorSession(existing, snapshot, buildCourseLayer(snapshot));
    }

    // A new session pins the version the DATABASE calls current. Resolving it
    // from the newest directory on disk would open sessions against snapshots
    // whose course rows are gone.
    const version = await publishedVersion(courseId);
    if (!version) throw new Error(`course ${courseId} has no published version`);

    const snapshot = await loadSnapshot(courseId, version);
    const [row] = await db
      .insert(sessions)
      .values({
        learnerId,
        courseId,
        snapshotVersion: snapshot.version,
        model: snapshot.agentConfig.model ?? "claude-opus-5-5",
        status: "active",
      })
      .returning();

    if (!row) throw new Error("failed to open session");

    await noteSessionStart(learnerId, courseId);
    await track({
      courseId,
      learnerId,
      sessionId: row.id,
      eventType: "session_started",
      payload: { snapshotVersion: snapshot.version, model: row.model },
    });

    return new TutorSession(row, snapshot, buildCourseLayer(snapshot));
  }

  /**
   * Load by id. Ownership is a QUERY PREDICATE, not a fetch followed by an
   * `if` — the turn endpoint is a public one and the id is attacker-controlled.
   */
  static async load(id: string, learnerId: string): Promise<TutorSession> {
    const row = await db.query.sessions.findFirst({
      where: and(eq(sessions.id, id), eq(sessions.learnerId, learnerId)),
    });
    if (!row) throw new SessionNotFoundError(`session ${id} not found`);
    const snapshot = await loadSnapshot(row.courseId, row.snapshotVersion);
    return new TutorSession(row, snapshot, buildCourseLayer(snapshot));
  }

  async end(): Promise<void> {
    await db
      .update(sessions)
      .set({ status: "completed", completedAt: new Date() })
      .where(eq(sessions.id, this.row.id));
    // Release the warm grading box. Left alone it would idle out on its own,
    // but a finished session has no reason to hold a microVM for 15 minutes.
    await graderSandbox.release(this.row.id).catch(() => {});
    await track({
      courseId: this.row.courseId,
      learnerId: this.row.learnerId,
      sessionId: this.row.id,
      eventType: "session_ended",
    });
  }

  /**
   * Newest-last slice for hydrating the chat panel.
   *
   * `system` rows are excluded for the same reason `history()` excludes them,
   * arrived at from the other direction: they are the per-turn state message,
   * persisted for audit only. Without the filter every reload replayed them
   * into the dock, where anything not roled "user" renders as the tutor — so
   * roughly a third of the visible history was lines like "Learner is on
   * Lesson 3, Phase 1. Running example: none yet", attributed to a tutor that
   * never said them. That is a large part of what made the dock read as a
   * wall of text.
   */
  async recentMessages(limit = 50) {
    const rows = await db.query.sessionMessages.findMany({
      where: and(
        eq(sessionMessages.sessionId, this.row.id),
        ne(sessionMessages.role, "system"),
      ),
      orderBy: desc(sessionMessages.seq),
      limit,
    });
    return rows.reverse();
  }

  /** Full history, oldest first. Rebuilt from Postgres on every turn. */
  private async history(): Promise<Anthropic.MessageParam[]> {
    const rows = await db.query.sessionMessages.findMany({
      where: eq(sessionMessages.sessionId, this.row.id),
      orderBy: asc(sessionMessages.seq),
    });

    // Replayed exactly as sent, each turn's state message included where it
    // was: Opus 5.5 rejects or drops thinking whose conversation changed.
    return replayHistory(rows, this.row.model);
  }

  private async append(
    role: "user" | "assistant" | "system",
    content: string | Anthropic.ContentBlockParam[],
  ): Promise<number> {
    const [row] = await db
      .insert(sessionMessages)
      .values({
        sessionId: this.row.id,
        seq: sql`(select coalesce(max(seq), 0) + 1 from ${sessionMessages} where session_id = ${this.row.id})`,
        role,
        content,
      })
      .returning({ seq: sessionMessages.seq });

    await db
      .update(sessions)
      .set({ messageCount: sql`${sessions.messageCount} + 1` })
      .where(eq(sessions.id, this.row.id));

    return row?.seq ?? 0;
  }

  /**
   * The most recent widget the tutor emitted this session, ready to remount.
   *
   * Widgets arrive as stream events, so without this a page reload empties the
   * lesson pane even though the conversation still refers to the widget. The
   * source is already durable — it is the `emitWidget` tool_use block in
   * history — so rehydration is a query, not new state.
   *
   * The widget's own internal state is NOT restored: it remounts fresh, because
   * that state only ever existed inside the VM.
   */
  async latestWidget(): Promise<{
    id: string;
    title: string;
    source: Record<string, string>;
    context: Record<string, unknown>;
    slot: "reader" | "exercise";
    lessonId: number;
  } | null> {
    // The tool_result beside it says which lesson it went over ("over lesson
    // N", written by the emitWidget handler). Calls from before that was
    // written have none, and fall back below.
    const rows = await db.execute<{ input: unknown; id: string; result: string | null }>(sql`
      select b->'input' as input, b->>'id' as id,
             (
               select r->>'content'
               from ${sessionMessages} s2,
                    lateral jsonb_array_elements(
                      case when jsonb_typeof(s2.content) = 'array' then s2.content else '[]'::jsonb end
                    ) r
               where s2.session_id = s.session_id
                 and s2.seq > s.seq
                 and r->>'type' = 'tool_result'
                 and r->>'tool_use_id' = b->>'id'
               limit 1
             ) as result
      from ${sessionMessages} s,
           lateral jsonb_array_elements(
             case when jsonb_typeof(s.content) = 'array' then s.content else '[]'::jsonb end
           ) b
      where s.session_id = ${this.row.id}
        and b->>'type' = 'tool_use'
        and b->>'name' = 'emitWidget'
      order by s.seq desc
      limit 1
    `);

    const row = (rows as unknown as { input: unknown; id: string; result: string | null }[])[0];
    const input = row?.input as
      | { title?: unknown; source?: unknown; contextKeys?: unknown; slot?: unknown }
      | undefined;
    if (!input) return null;

    const source = input.source as Record<string, string> | undefined;
    // The same shape check the tool applies. A malformed historical call must
    // not resurrect as a broken island on every page load.
    if (!source || typeof source !== "object") return null;
    if (!source["main.ts"] && !source["main.js"]) return null;

    const progress = await getOrCreateProgress(this.row.learnerId, this.row.courseId);
    // Where it was mounted, if the result recorded it and the lesson still
    // exists; otherwise where the learner is now. Either way the context is
    // built against the same lesson, so the two cannot disagree.
    const recorded = Number(/over lesson (\d+)/.exec(row?.result ?? "")?.[1]);
    const lessonId =
      Number.isInteger(recorded) && findLesson(this.snapshot, recorded)
        ? recorded
        : progress.currentLesson;
    return {
      // Historical calls predate the id being carried, hence the fallback.
      id: row?.id ?? "restored",
      title: String(input.title ?? "Widget"),
      source,
      context: await buildWidgetContext(this.snapshot, lessonId, input.contextKeys),
      // The handler downgrades an exercise-slot widget on a lesson without an
      // exercise, and says so in the result.
      slot:
        input.slot === "exercise" && !/lesson pane/.test(row?.result ?? "")
          ? "exercise"
          : "reader",
      lessonId,
    };
  }

  /** Layer 4 — volatile per-turn state. Rebuilt from Postgres, never cached. */
  private async stateMessage(
    place: TurnPlace,
    history: Anthropic.MessageParam[],
  ): Promise<{
    message: Anthropic.MessageParam;
    text: string;
    currentLesson: number;
    viewingLesson: number;
  }> {
    const p = await getOrCreateProgress(this.row.learnerId, this.row.courseId);
    // Only a lesson this snapshot has. Anything else is the client being wrong
    // or stale, and the tutor's own lesson is the honest fallback.
    const viewed =
      place.viewingLesson !== undefined ? findLesson(this.snapshot, place.viewingLesson) : null;
    const viewingLesson = viewed ? viewed.lesson.id : p.currentLesson;
    const totalLessons = this.snapshot.phases.reduce(
      (n, phase) => n + phase.lessons.length,
      0,
    );
    const text = stateText({
      lesson: p.currentLesson,
      phase: p.currentPhase,
      runningExample: p.runningExample,
      completedCount: p.completedLessons.length,
      totalLessons,
      viewing:
        viewed && viewed.lesson.id !== p.currentLesson
          ? { lesson: viewed.lesson.id, title: viewed.lesson.title }
          : undefined,
      recipesStale: recipesStale(history),
    });

    return {
      message: stateParam(this.row.model, text),
      text,
      currentLesson: p.currentLesson,
      viewingLesson,
    };
  }

  private systemBlocks(): Anthropic.TextBlockParam[] {
    return systemBlocks(this.courseLayer);
  }

  /**
   * Write the cached prefix without spending a turn on it (§9.3).
   *
   * Fired when a learner opens the course page but has not typed yet: first-turn
   * latency is user-visible, the prefix is large, and there is a natural quiet
   * moment before traffic. The breakpoint is on the course layer, not on the
   * placeholder user message.
   */
  async prewarm(): Promise<void> {
    try {
      await anthropic.messages.create({
        model: this.row.model,
        max_tokens: 1,
        tools: TUTOR_TOOLS,
        system: this.systemBlocks(),
        messages: [{ role: "user", content: "." }],
      });
    } catch (err) {
      console.warn("[tutor] prewarm failed (non-fatal)", err);
    }
  }

  /** Token count of the stable prefix. Used by the cache regression test. */
  async measurePrefix(): Promise<number> {
    const counted = await anthropic.messages.countTokens({
      model: this.row.model,
      tools: TUTOR_TOOLS,
      system: this.systemBlocks(),
      messages: [{ role: "user", content: "hi" }],
    });
    if (counted.input_tokens < MIN_CACHEABLE_PREFIX_TOKENS) {
      console.warn(
        `[cache] prefix is ${counted.input_tokens} tokens, below the ${MIN_CACHEABLE_PREFIX_TOKENS}-token ` +
          `minimum for ${this.row.model}. It will not cache, silently.`,
      );
    }
    return counted.input_tokens;
  }

  /**
   * One learner turn. Emits events to the caller's stream, runs any tool calls,
   * and loops until Claude stops asking for tools.
   */
  async *prompt(
    input: TurnInput,
    signal: AbortSignal,
    place: TurnPlace = {},
  ): AsyncGenerator<TutorEvent> {
    const text = renderTurnInput(input);

    const messages = await this.history();
    messages.push({ role: "user", content: text });
    // The seq of the opening user message identifies the turn. Every API call
    // this turn makes — the first, plus one per tool round — is recorded under
    // it, so `turn_usage` groups by turn instead of by request.
    const turnSeq = await this.append("user", text);

    // Volatile state goes HERE, after the cached history — never in `system`.
    // This is the whole reason the prefix stays warm across a lesson change.
    const state = await this.stateMessage(place, messages);
    // Kept in place for the rest of the turn and replayed there afterwards:
    // the history only ever grows at the end.
    await this.append("system", state.text);
    messages.push(state.message);

    const pending: TutorEvent[] = [];
    const emit = (e: TutorEvent) => pending.push(e);
    const toolCtx: ToolContext = {
      sessionId: this.row.id,
      learnerId: this.row.learnerId,
      courseId: this.row.courseId,
      snapshot: this.snapshot,
      currentLesson: state.currentLesson,
      viewingLesson: state.viewingLesson,
      emit,
    };

    for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
      const startedAt = Date.now();

      const stream = anthropic.messages.stream(
        {
          model: this.row.model,
          max_tokens: 32_000,
          system: this.systemBlocks(),
          tools: TUTOR_TOOLS,
          messages: withCacheBreakpoints(messages),
          // `block_binding` is typed only in the SDK's beta namespace; the
          // header below is what lets the API accept it.
          thinking: THINKING as unknown as Anthropic.MessageCreateParams["thinking"],
        },
        { signal, headers: { "anthropic-beta": THINKING_BINDING_BETA } },
      );

      for await (const event of stream) {
        if (event.type === "message_start") {
          logDroppedThinking(this.row.id, event.message);
          continue;
        }
        if (event.type !== "content_block_delta") continue;
        if (event.delta.type === "text_delta") {
          yield { type: "stream", delta: event.delta.text };
        } else if (event.delta.type === "thinking_delta") {
          yield { type: "thinking", delta: event.delta.thinking };
        }
      }

      const response = await stream.finalMessage();
      const usage = summarizeUsage(response.usage);
      await recordTurnUsage({
        sessionId: this.row.id,
        turnSeq,
        model: this.row.model,
        usage,
        stopReason: response.stop_reason,
        durationMs: Date.now() - startedAt,
      });
      await db
        .update(sessions)
        .set({
          tokenCount: sql`${sessions.tokenCount} + ${usage.totalInputTokens + usage.outputTokens}`,
        })
        .where(eq(sessions.id, this.row.id));

      // Checked BEFORE content is read.
      if (response.stop_reason === "refusal") {
        yield { type: "refusal", category: null };
        return;
      }

      messages.push({ role: "assistant", content: response.content });
      await this.append("assistant", response.content as Anthropic.ContentBlockParam[]);

      // Commit every round, not just the last one. Text the tutor streamed
      // before reaching for a tool used to be visible while it streamed and
      // then vanish when the turn ended — `message` carried only the final
      // round's content and the streaming buffer was wiped — and then reappear
      // on the next page load, because Postgres had it all along. One
      // assistant row per round is what history replays, so emitting one event
      // per round is what makes the live view match it.
      if (response.stop_reason === "tool_use") {
        yield { type: "message", content: response.content };
      }

      if (response.stop_reason !== "tool_use") {
        if (response.stop_reason === "max_tokens") {
          yield {
            type: "error",
            message: "The tutor ran out of room mid-answer. Ask it to keep going.",
          };
        }
        yield { type: "message", content: response.content };
        return;
      }

      // Execute every tool_use block in this turn and return ALL results in ONE
      // user message. Splitting them trains Claude out of parallel tool calls;
      // omitting one 400s the next request.
      const toolUses = response.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
      );

      // Announce the work BEFORE doing it. `runTool` emits its own start/end
      // pair into `pending`, but `pending` only drains after every tool in the
      // round has resolved — so start and end used to arrive microseconds
      // apart, and the "running evaluateExercise" line was never on screen
      // during the 700ms+ the learner actually spends waiting for a grade.
      for (const block of toolUses) {
        yield { type: "tool", name: block.name, phase: "start" };
      }

      const results = await Promise.all(toolUses.map((b) => runTool(toolCtx, b)));

      while (pending.length) yield pending.shift()!;

      messages.push({ role: "user", content: results });
      await this.append("user", results);
    }

    yield {
      type: "error",
      message: `The tutor took more than ${MAX_TOOL_ITERATIONS} steps on one answer and was stopped. Try asking again.`,
    };
  }
}
