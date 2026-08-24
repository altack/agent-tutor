import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { avg, count, desc, eq, sql } from "drizzle-orm";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { sessions, turnUsage } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { relativeTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Analytics · Studio" };

/**
 * Analytics, kept deliberately secondary.
 *
 * The first panel is not learner-facing: it is the prompt cache hit rate, which
 * §16.4 makes a primary SLI. A regression there is completely silent - no
 * error, no warning, just a bill roughly 14.8x what it should be. It lives on
 * the course page because a course is the unit that can break it, through a
 * course layer that changes per turn or a model swapped mid-flight.
 */
export default async function AnalyticsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const course = await ownedCourse(id, user.id).catch(() => null);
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
  const actual = cache.uncached * rate + cache.write * rate * 2 + cache.read * rate * 0.1;
  const uncachedCost = (cache.uncached + cache.write + cache.read) * rate;

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>Analytics</h1>
          <p className="studio-head-sub">
            What this course has actually cost and how it has been used. Nothing
            here is estimated.
          </p>
        </div>
      </header>

      {cache.turns === 0 ? (
        <div className="empty">
          <h2 className="title-m">No sessions yet</h2>
          <p className="small dim" style={{ maxWidth: "48ch" }}>
            Numbers appear once somebody has been taught this course. Until then
            there is nothing honest to show.
          </p>
        </div>
      ) : (
        <>
          <div className="stat-row">
            <div className="stat">
              <span className="stat-value">{(cache.hit * 100).toFixed(1)}%</span>
              <span className="stat-label">Prompt cache hit rate over {cache.turns} turns</span>
            </div>
            <div className="stat">
              <span className="stat-value">${actual.toFixed(2)}</span>
              <span className="stat-label">
                Input spend. ${uncachedCost.toFixed(2)} without caching
                {actual > 0 ? `, ${(uncachedCost / actual).toFixed(1)}x saved` : ""}
              </span>
            </div>
            <div className="stat">
              <span className="stat-value">{recent.length}</span>
              <span className="stat-label">Recent sessions, newest first</span>
            </div>
          </div>

          {cache.coldTurns > 0 ? (
            <p className="notice notice-danger" style={{ marginTop: "var(--s5)" }}>
              <WarningCircleIcon size={16} />
              <span>
                <strong>
                  {cache.coldTurns} turn{cache.coldTurns === 1 ? "" : "s"} past the first read
                  nothing from the cache.
                </strong>{" "}
                Something volatile is sitting ahead of the conversation history.
                This failure has no symptom other than the bill.
              </span>
            </p>
          ) : (
            <p className="small faint" style={{ marginTop: "var(--s4)" }}>
              Healthy. Expect above 99% once a session is past its first turn.
            </p>
          )}

          <section style={{ marginTop: "var(--s7)" }}>
            <div className="section-head" style={{ marginBottom: "var(--s3)" }}>
              <h2 className="title-l">Recent sessions</h2>
            </div>
            <div className="table-scroll">
              <table className="data-table">
              <thead>
                <tr>
                  <th>Started</th>
                  <th>Status</th>
                  <th>Snapshot</th>
                  <th>Model</th>
                  <th className="num">Messages</th>
                  <th className="num">Tokens</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((s) => (
                  <tr key={s.id}>
                    <td>{relativeTime(s.startedAt.toISOString())}</td>
                    <td>{s.status}</td>
                    <td className="mono">v{s.snapshotVersion}</td>
                    <td className="mono">{s.model}</td>
                    <td className="num">{s.messageCount}</td>
                    <td className="num">{s.tokenCount.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
