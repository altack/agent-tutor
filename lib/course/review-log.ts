/**
 * The adversarial review's audit trail: append-only, hash-chained.
 *
 * Every step of a review (each finding, each response and the evidence behind
 * it, each revision with its full before and after, each ruling, everything
 * the host decided on its own) is one event. Each event's hash covers the
 * previous event's hash and a canonical encoding of the event itself, so:
 *
 *   - changing any event changes its hash, and every later `prevHash` stops
 *     matching;
 *   - removing or reordering events breaks the sequence or the links;
 *   - cutting events off the end is caught by the head hash the review row
 *     keeps once it closes.
 *
 * `verifyChain` recomputes all of it, so whoever reads a review can tell
 * whether it is the one that ran (Studio showed the answer next to the record;
 * nothing displays reviews since it was removed).
 * This is tamper evidence, not tamper proofing: someone with write access to
 * the database could rewrite the whole chain consistently. Anchoring the head
 * hash somewhere else (a signed log line, an external timestamp) is the step
 * after this one.
 *
 * Pure: no database here. lib/course/review-store.ts persists events through
 * the `ReviewStore` port, so the chain is testable without Postgres.
 */
import { createHash } from "node:crypto";

export const GENESIS = "0".repeat(64);

/** `human` is reserved for the feedback phase, which opens only after a review closes. */
export type ReviewActor = "reviewer" | "author" | "host" | "human";

export interface ReviewEventInput {
  actor: ReviewActor;
  kind: string;
  lessonId?: number | null;
  findingId?: string | null;
  payload: Record<string, unknown>;
}

export interface ChainedEvent {
  reviewId: string;
  seq: number;
  at: string;
  actor: ReviewActor;
  kind: string;
  lessonId: number | null;
  findingId: string | null;
  payload: Record<string, unknown>;
  prevHash: string;
  hash: string;
}

export interface ReviewStore {
  insert(event: ChainedEvent): Promise<void>;
}

/**
 * JSON with object keys sorted at every level, so the encoding does not depend
 * on key order. Postgres `jsonb` does not keep the order it was given, and the
 * hash must survive the round trip.
 */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value === undefined ? null : value);
  }
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v === undefined ? null : v)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

/**
 * What `jsonb` will store, made explicit before hashing: no NUL characters
 * (Postgres refuses them), no lone surrogates (refused too), and nothing JSON
 * cannot carry. Model output can contain any of these.
 */
export function clean<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_k, v) =>
      typeof v === "string"
        ? v.replace(/\u0000/g, "").replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�")
        : v,
    ),
  ) as T;
}

export function hashEvent(e: Omit<ChainedEvent, "hash">): string {
  const body = canonical({
    reviewId: e.reviewId,
    seq: e.seq,
    at: e.at,
    actor: e.actor,
    kind: e.kind,
    lessonId: e.lessonId,
    findingId: e.findingId,
    payload: e.payload,
  });
  return createHash("sha256").update(`${e.prevHash}\n${body}`).digest("hex");
}

export type ChainCheck =
  | { ok: true; count: number }
  | { ok: false; count: number; seq: number; reason: string };

/**
 * Recompute the chain. `headHash` is the review row's, null while it runs:
 * with it, a chain missing its last events fails too.
 */
export function verifyChain(events: ChainedEvent[], headHash: string | null = null): ChainCheck {
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  let prev = GENESIS;
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i]!;
    const fail = (reason: string): ChainCheck => ({ ok: false, count: sorted.length, seq: e.seq, reason });
    if (e.seq !== i + 1) return fail(`expected entry ${i + 1}, found ${e.seq}: an entry is missing`);
    if (e.prevHash !== prev) return fail("does not follow the entry before it");
    if (hashEvent(e) !== e.hash) return fail("its content does not match its hash: it was changed");
    prev = e.hash;
  }
  if (headHash && prev !== headHash) {
    return {
      ok: false,
      count: sorted.length,
      seq: sorted.length,
      reason: "the trail ends before the entry the review closed on: entries were removed from the end",
    };
  }
  return { ok: true, count: sorted.length };
}

/**
 * Appends events in order. Lessons are reviewed concurrently, so appends are
 * queued: each one takes the next sequence number and the previous hash only
 * after the one before it is stored.
 */
export class ReviewLog {
  private seq = 0;
  private prev = GENESIS;
  private queue: Promise<unknown> = Promise.resolve();
  private failure: unknown = null;

  constructor(
    readonly reviewId: string,
    private readonly store: ReviewStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  append(input: ReviewEventInput): Promise<ChainedEvent> {
    const run = this.queue.then(async () => {
      // A failed write leaves a gap no later event may paper over.
      if (this.failure) throw new Error("the review log stopped after a failed write");
      const draft: Omit<ChainedEvent, "hash"> = {
        reviewId: this.reviewId,
        seq: this.seq + 1,
        at: this.now().toISOString(),
        actor: input.actor,
        kind: input.kind,
        lessonId: input.lessonId ?? null,
        findingId: input.findingId ?? null,
        payload: clean(input.payload),
        prevHash: this.prev,
      };
      const event: ChainedEvent = { ...draft, hash: hashEvent(draft) };
      try {
        await this.store.insert(event);
      } catch (err) {
        this.failure = err;
        throw err;
      }
      this.seq = event.seq;
      this.prev = event.hash;
      return event;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  /** Waits for every queued append. */
  async settled(): Promise<void> {
    await this.queue;
    if (this.failure) throw this.failure;
  }

  get head(): string {
    return this.prev;
  }

  get count(): number {
    return this.seq;
  }
}
