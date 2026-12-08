import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { avg, count, desc, eq, sql } from "drizzle-orm";
import {
  ChartLineUpIcon,
  CheckCircleIcon,
  CoinsIcon,
  LightningIcon,
  UsersIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { db } from "@/lib/db";
import { enrollments, progress, sessions, turnUsage } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { ownedCourse } from "@/lib/course/owner";
import { plural, relativeTime } from "@/lib/format";
import { TeachArt } from "@/components/marketing/art";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Insights · Studio" };

/**
 * Insights, kept deliberately secondary.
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

  const [recent, [enrolRow], progressRows] = await Promise.all([
    db.query.sessions.findMany({
      where: eq(sessions.courseId, id),
      orderBy: desc(sessions.startedAt),
      limit: 20,
    }),
    db.select({ n: count() }).from(enrollments).where(eq(enrollments.courseId, id)),
    db.select({ done: progress.completedLessons }).from(progress).where(eq(progress.courseId, id)),
  ]);

  const learners = Number(enrolRow?.n ?? 0);
  const total = course.totalLessons || 0;
  const finished = total ? progressRows.filter((r) => (r.done?.length ?? 0) >= total).length : 0;
  const avgDone =
    total && progressRows.length
      ? progressRows.reduce((n, r) => n + Math.min(r.done?.length ?? 0, total), 0) / (progressRows.length * total)
      : 0;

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
      <div className="cs-intro">
        <div>
          <h2>Insights</h2>
          <p>How the course has been used, and what teaching it has cost. Nothing here is estimated.</p>
        </div>
      </div>

      {cache.turns === 0 && learners === 0 ? (
        <section className="cs-empty tone-mint">
          <div className="cs-empty-art">
            <TeachArt />
          </div>
          <div>
            <h2>No learners yet</h2>
            <p>Numbers appear once somebody has been taught this course. Until then there is nothing honest to show.</p>
          </div>
        </section>
      ) : (
        <>
          <ul className="cs-stats">
            <li className="tone-lav">
              <UsersIcon size={18} weight="fill" />
              <b>{learners}</b>
              <span>{learners === 1 ? "Learner enrolled" : "Learners enrolled"}</span>
            </li>
            <li className="tone-mint">
              <ChartLineUpIcon size={18} weight="fill" />
              <b>{Math.round(avgDone * 100)}%</b>
              <span>
                Average progress{finished ? ` · ${finished} finished` : ""}
              </span>
            </li>
            <li className="tone-sky">
              <LightningIcon size={18} weight="fill" />
              <b>{cache.turns ? `${(cache.hit * 100).toFixed(1)}%` : "-"}</b>
              <span>Prompt cache hits over {plural(cache.turns, "turn")}</span>
            </li>
            <li className="tone-butter">
              <CoinsIcon size={18} weight="fill" />
              <b>${actual.toFixed(2)}</b>
              <span>
                Input spend
                {actual > 0 ? ` · ${(uncachedCost / actual).toFixed(1)}x saved by caching` : ""}
              </span>
            </li>
          </ul>

          {cache.turns > 0 &&
            (cache.coldTurns > 0 ? (
              <p className="cs-health" data-bad>
                <WarningCircleIcon size={18} weight="fill" />
                <span>
                  <b>
                    {cache.coldTurns} turn{cache.coldTurns === 1 ? "" : "s"} past the first read nothing from the cache.
                  </b>{" "}
                  Something volatile sits ahead of the conversation history. This failure has no symptom but the bill.
                </span>
              </p>
            ) : (
              <p className="cs-health">
                <CheckCircleIcon size={18} weight="fill" />
                <span>
                  <b>Caching is healthy.</b> Expect above 99% once a session is past its first turn.
                </span>
              </p>
            ))}

          {recent.length > 0 && (
            <section className="cs-panel cs-table-wrap" aria-labelledby="ins-recent">
              <div className="cs-panel-head">
                <h3 id="ins-recent">Recent sessions</h3>
                <span>Newest first</span>
              </div>
              <div className="cs-table-scroll">
                <table className="cs-table">
                  <thead>
                    <tr>
                      <th>Started</th>
                      <th>Status</th>
                      <th>Version</th>
                      <th>Model</th>
                      <th className="num">Messages</th>
                      <th className="num">Tokens</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((r) => (
                      <tr key={r.id}>
                        <td>{relativeTime(r.startedAt.toISOString())}</td>
                        <td>
                          <span className={`ui-badge dot ${r.status === "active" ? "ok" : ""}`}>{r.status}</span>
                        </td>
                        <td className="cs-mono">v{r.snapshotVersion}</td>
                        <td className="cs-mono">{r.model}</td>
                        <td className="num">{r.messageCount}</td>
                        <td className="num">{r.tokenCount.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}
