import { notFound } from "next/navigation";
import { and, avg, count, desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { courses, sessions, turnUsage } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Course analytics.
 *
 * The first panel is not learner-facing — it is the prompt cache hit rate,
 * which §16.4 makes a primary SLI. A regression there is completely silent: no
 * error, no warning, just a bill roughly 14.8x what it should be. It is
 * surfaced here because a course is the unit that can break it (a course layer
 * that changes per turn, a model swapped mid-flight).
 */
export default async function AnalyticsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();

  const course = await db.query.courses.findFirst({
    where: and(eq(courses.id, id), eq(courses.creatorId, user.id)),
  });
  if (!course) notFound();

  const [cacheRow] = await db
    .select({
      turns: count(),
      avgHit: avg(turnUsage.cacheHitRatio),
      read: sql<number>`coalesce(sum(${turnUsage.cacheReadTokens}), 0)`,
      write: sql<number>`coalesce(sum(${turnUsage.cacheWriteTokens}), 0)`,
      uncached: sql<number>`coalesce(sum(${turnUsage.uncachedTokens}), 0)`,
      coldTurns: sql<number>`coalesce(sum(case when ${turnUsage.cacheReadTokens} = 0 and ${turnUsage.turnSeq} >= 2 then 1 else 0 end), 0)`,
    })
    .from(turnUsage)
    .innerJoin(sessions, eq(sessions.id, turnUsage.sessionId))
    .where(eq(sessions.courseId, id));

  const recent = await db.query.sessions.findMany({
    where: eq(sessions.courseId, id),
    orderBy: desc(sessions.startedAt),
    limit: 20,
  });

  const cache = {
    turns: Number(cacheRow?.turns ?? 0),
    hit: Number(cacheRow?.avgHit ?? 0),
    read: Number(cacheRow?.read ?? 0),
    write: Number(cacheRow?.write ?? 0),
    uncached: Number(cacheRow?.uncached ?? 0),
    coldTurns: Number(cacheRow?.coldTurns ?? 0),
  };

  // $5/MTok input; a 1h cache write costs 2x and a read 0.1x.
  const rate = 5 / 1_000_000;
  const actual =
    cache.uncached * rate + cache.write * rate * 2 + cache.read * rate * 0.1;
  const uncachedCost = (cache.uncached + cache.write + cache.read) * rate;

  return (
    <>
      <h1 style={{ marginBottom: 4 }}>{course.name}</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        Analytics
      </p>

      <div className="grid" style={{ marginBottom: 20 }}>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Prompt cache hit rate</h3>
          <p style={{ fontSize: 30, margin: "0 0 4px" }}>
            {(cache.hit * 100).toFixed(1)}%
          </p>
          <p className="muted small" style={{ margin: 0 }}>
            over {cache.turns} turns.{" "}
            {cache.coldTurns > 0 ? (
              <strong style={{ color: "var(--bad)" }}>
                {cache.coldTurns} turn{cache.coldTurns === 1 ? "" : "s"} past the
                first read nothing — something volatile is sitting ahead of the
                history.
              </strong>
            ) : (
              "Healthy. Expect 99%+ once a session is past its first turn."
            )}
          </p>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Input spend</h3>
          <p style={{ fontSize: 30, margin: "0 0 4px" }}>${actual.toFixed(2)}</p>
          <p className="muted small" style={{ margin: 0 }}>
            ${uncachedCost.toFixed(2)} without caching —{" "}
            {actual > 0 ? `${(uncachedCost / actual).toFixed(1)}x` : "—"} saved.
          </p>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Sessions</h3>
          <p style={{ fontSize: 30, margin: "0 0 4px" }}>{recent.length}</p>
          <p className="muted small" style={{ margin: 0 }}>
            most recent {recent.length}, newest first
          </p>
        </div>
      </div>

      <h3>Recent sessions</h3>
      <table className="small" style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead className="muted">
          <tr>
            <th align="left">Started</th>
            <th align="left">Status</th>
            <th align="left">Snapshot</th>
            <th align="left">Model</th>
            <th align="right">Messages</th>
            <th align="right">Tokens</th>
          </tr>
        </thead>
        <tbody>
          {recent.map((s) => (
            <tr key={s.id} style={{ borderTop: "1px solid var(--line)" }}>
              <td className="muted">{s.startedAt.toISOString().slice(0, 16).replace("T", " ")}</td>
              <td>{s.status}</td>
              <td className="muted">v{s.snapshotVersion}</td>
              <td className="muted">{s.model}</td>
              <td align="right">{s.messageCount}</td>
              <td align="right">{s.tokenCount.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
