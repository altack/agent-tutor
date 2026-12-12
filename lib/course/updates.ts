/**
 * Moving a learner to the newest version of a course (see ./changes).
 *
 * A learner's session is pinned to the version it opened on, and stays there
 * for the rest of that visit. When they come back and the course has a newer
 * version, `moveToLatest` ends the old session, carries their progress over
 * and opens a session on the newest version, in one transaction. The new
 * session remembers the version they came from, so the changes since are
 * shown once.
 */
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { courseSnapshots, lessonChecks, progress, sessionMessages, sessions } from "@/lib/db/schema";
import { withoutThinking } from "@/lib/tutor/cache";
import type { Session } from "@/lib/db/schema";
import {
  carryChecks,
  carryProgress,
  composeLinks,
  describeChanges,
  linkByTitle,
  type LessonBrief,
  type LessonLink,
  type VersionChanges,
} from "./changes";
import { loadSnapshot } from "./snapshot";
import type { CourseSnapshot } from "./types";

export interface CourseUpdate {
  from: string;
  to: string;
  /** Each version's changes on the way, oldest first. */
  steps: { version: string; changes: VersionChanges }[];
  /** The newest version's lessons in terms of the old one's. */
  links: LessonLink[];
}

async function briefManifest(courseId: string, version: string): Promise<LessonBrief[]> {
  const s = await loadSnapshot(courseId, version);
  // Titles only: without each lesson's text, nothing reads as changed.
  return s.phases.flatMap((p) => p.lessons.map((l) => ({ id: l.id, title: l.title, objectives: l.objectives ?? [], digest: "" })));
}

/**
 * The way from one version to a newer one, through the changes each version
 * recorded. Where a version recorded none, the two ends are matched by title.
 */
export async function updateBetween(courseId: string, from: string, to: string): Promise<CourseUpdate> {
  const rows = await db.query.courseSnapshots.findMany({
    where: eq(courseSnapshots.courseId, courseId),
    columns: { version: true, changes: true },
  });
  const recorded = new Map(rows.map((r) => [r.version, r.changes]));
  const steps: CourseUpdate["steps"] = [];
  let at = to;
  while (at !== from && steps.length < rows.length) {
    const changes = recorded.get(at);
    if (!changes) break;
    steps.unshift({ version: at, changes });
    at = changes.from;
  }
  if (at === from && steps.length) {
    const links = steps.slice(1).reduce((acc, s) => composeLinks(acc, s.changes.links), steps[0]!.changes.links);
    return { from, to, steps, links };
  }
  const [prev, next] = await Promise.all([briefManifest(courseId, from), briefManifest(courseId, to)]);
  const changes = describeChanges({ from, kind: "update", prev, next, links: linkByTitle(prev, next) });
  return { from, to, steps: [{ version: to, changes }], links: changes.links };
}

/** Whether an update has anything to tell the learner: audio alone does not. */
export function worthTelling(u: CourseUpdate): boolean {
  return u.steps.some((s) => s.changes.summary || s.changes.added.length || s.changes.removed.length || s.changes.changed.length);
}

/**
 * Open a session on `snapshot` (the newest version) for a learner whose
 * active session, if any, is `existing`. Returns null when another request
 * moved them first; the caller opens again.
 */
export async function moveToLatest(
  learnerId: string,
  courseId: string,
  snapshot: CourseSnapshot,
  existing: Session | undefined,
): Promise<Session | null> {
  const latest = snapshot.version;
  const place = await db.query.progress.findFirst({
    where: and(eq(progress.learnerId, learnerId), eq(progress.courseId, courseId)),
  });
  // The version the learner's lesson ids belong to.
  const from = place?.version ?? existing?.snapshotVersion ?? null;
  const update = from && from !== latest ? await updateBetween(courseId, from, latest) : null;

  return db.transaction(async (tx) => {
    if (existing) {
      const ended = await tx
        .update(sessions)
        .set({ status: "completed", completedAt: new Date() })
        .where(and(eq(sessions.id, existing.id), eq(sessions.status, "active")))
        .returning({ id: sessions.id });
      if (!ended.length) return null;
    }

    if (place && update) {
      const order = snapshot.phases.flatMap((p) => p.lessons.map((l) => l.id));
      const carried = carryProgress(
        {
          currentLesson: place.currentLesson,
          completedLessons: place.completedLessons,
          skippedLessons: place.skippedLessons,
        },
        update.links,
        order,
      );
      const phase = snapshot.phases.findIndex((p) => p.lessons.some((l) => l.id === carried.currentLesson));
      await tx
        .update(progress)
        .set({ ...carried, currentPhase: Math.max(0, phase), version: latest })
        .where(eq(progress.id, place.id));

      // Finished checks go with their lessons. Deleted and written back, so a
      // renumbering never meets the row it is replacing.
      const mine = and(eq(lessonChecks.learnerId, learnerId), eq(lessonChecks.courseId, courseId));
      const checks = await tx.delete(lessonChecks).where(mine).returning();
      const kept = carryChecks(checks, update.links).map(({ id: _, ...c }) => ({ ...c, version: latest }));
      if (kept.length) await tx.insert(lessonChecks).values(kept);
    } else if (place && !place.version) {
      await tx.update(progress).set({ version: latest }).where(eq(progress.id, place.id));
    }

    const [row] = await tx
      .insert(sessions)
      .values({
        learnerId,
        courseId,
        snapshotVersion: latest,
        model: snapshot.agentConfig.model ?? "claude-opus-5-5",
        status: "active",
        updatedFrom: update && worthTelling(update) ? update.from : null,
      })
      .returning();
    if (!row) throw new Error("failed to open session");
    if (existing) await carryConversation(tx, existing.id, row.id);
    return row;
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The conversation goes on in the new session: the learner sees it, and the
 * tutor remembers it. Without the thinking blocks, which belong to the old
 * version's system prompt (`withoutThinking`).
 */
export async function carryConversation(tx: Tx, from: string, to: string): Promise<number> {
  const rows = await tx.query.sessionMessages.findMany({
    where: eq(sessionMessages.sessionId, from),
    orderBy: asc(sessionMessages.seq),
  });
  const kept = rows.flatMap((r) => {
    const content = withoutThinking(r.content);
    return content === null ? [] : [{ role: r.role, content: content as typeof r.content, createdAt: r.createdAt }];
  });
  if (!kept.length) return 0;
  await tx.insert(sessionMessages).values(kept.map((r, i) => ({ ...r, sessionId: to, seq: i + 1 })));
  await tx.update(sessions).set({ messageCount: kept.length }).where(eq(sessions.id, to));
  return kept.length;
}

/** What the learner is shown once, after being moved. */
export interface UpdateNotice {
  from: string;
  to: string;
  steps: {
    version: string;
    kind: VersionChanges["kind"];
    summary: string | null;
    added: string[];
    removed: string[];
    changed: string[];
  }[];
  done: number;
  total: number;
}

export async function updateNotice(
  session: Pick<Session, "courseId" | "updatedFrom" | "updateSeenAt" | "snapshotVersion">,
  done: number,
  total: number,
): Promise<UpdateNotice | null> {
  if (!session.updatedFrom || session.updateSeenAt) return null;
  const u = await updateBetween(session.courseId, session.updatedFrom, session.snapshotVersion).catch(() => null);
  if (!u) return null;
  return {
    from: u.from,
    to: u.to,
    steps: u.steps
      .map((s) => ({
        version: s.version,
        kind: s.changes.kind,
        summary: s.changes.summary,
        added: s.changes.added.map((l) => l.title),
        removed: s.changes.removed.map((l) => l.title),
        changed: s.changes.changed.map((l) => l.title),
      }))
      // A version that changed nothing a learner reads (audio, say) is left out.
      .filter((s) => s.summary || s.added.length || s.removed.length || s.changed.length),
    done,
    total,
  };
}
