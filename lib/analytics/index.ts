/**
 * Event ingestion and cache-hit telemetry.
 *
 * `recordTurnUsage` is the important one. §16.4 makes prompt cache hit rate a
 * primary SLI because a regression there is completely silent — no error, no
 * warning, just a bill that is ~14.8x what it should be. This is the detector.
 */
import { db } from "@/lib/db";
import { analyticsEvents, turnUsage } from "@/lib/db/schema";
import { assertCacheHealthy, type UsageReport } from "@/lib/tutor/cache";

export interface AnalyticsEvent {
  courseId: string;
  learnerId?: string | null;
  sessionId?: string | null;
  eventType: string;
  payload?: Record<string, unknown>;
}

export async function track(event: AnalyticsEvent): Promise<void> {
  try {
    await db.insert(analyticsEvents).values({
      courseId: event.courseId,
      learnerId: event.learnerId ?? null,
      sessionId: event.sessionId ?? null,
      eventType: event.eventType,
      payload: event.payload ?? {},
    });
  } catch (err) {
    // Analytics must never take a learning session down with it.
    console.error("[analytics] insert failed", err);
  }
}

export async function recordTurnUsage(input: {
  sessionId: string;
  turnSeq: number;
  model: string;
  usage: UsageReport;
  stopReason: string | null;
  durationMs: number;
}): Promise<void> {
  assertCacheHealthy(input.turnSeq, input.usage);
  try {
    await db.insert(turnUsage).values({
      sessionId: input.sessionId,
      turnSeq: input.turnSeq,
      model: input.model,
      uncachedTokens: input.usage.uncachedTokens,
      cacheReadTokens: input.usage.cacheReadTokens,
      cacheWriteTokens: input.usage.cacheWriteTokens,
      outputTokens: input.usage.outputTokens,
      cacheHitRatio: input.usage.cacheHitRatio,
      stopReason: input.stopReason,
      durationMs: input.durationMs,
    });
  } catch (err) {
    console.error("[analytics] turn usage insert failed", err);
  }
}

/**
 * Input cost for one turn, in dollars. Opus 5 input is $5/MTok; a cache write
 * at the 1h TTL costs 2x and a read costs 0.1x. Output is unaffected by caching
 * and is not counted here.
 */
export function turnInputCost(u: UsageReport, perMTok = 5): number {
  const rate = perMTok / 1_000_000;
  return (
    u.uncachedTokens * rate + u.cacheWriteTokens * rate * 2 + u.cacheReadTokens * rate * 0.1
  );
}
