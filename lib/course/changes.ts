/**
 * What changed between two versions of a course, and how a learner's progress
 * follows them to the newer one.
 *
 * Every published version records its changes against the version learners
 * were served before it (`course_snapshots.changes`). A learner on an older
 * version is moved to the newest one at the start of their next visit: the
 * changes along the way are shown once, and their progress is carried over
 * through each version's lesson map.
 *
 * The map is the careful part. A rebuild may re-plan the course, so lesson 5
 * of the new version need not be lesson 5 of the old one. Each new lesson
 * names the old lessons that taught the same material, and says whether it
 * also teaches material none of them did. Only a lesson whose every source
 * lesson was done, and that adds nothing new, counts as done: when the match
 * is unsure, the learner sees the lesson as not done rather than skipping it.
 *
 * Pure functions only: the builder records changes, the app reads them.
 */
import { createHash } from "node:crypto";
import type { Lesson } from "./types";

/** One lesson as the changes compare it. */
export interface LessonBrief {
  id: number;
  title: string;
  objectives: string[];
  /** Over what the learner reads: the body, the objectives and the exercise. */
  digest: string;
}

/** Where one lesson of the newer version came from. */
export interface LessonLink {
  /** The lesson in the newer version. */
  to: number;
  /** The lessons of the older version that taught the same material. */
  from: number[];
  /** Whether it also teaches material none of them did. */
  newMaterial: boolean;
}

export interface VersionChanges {
  /** The version these changes are measured from. */
  from: string;
  /** A rebuild re-plans the course; an update corrects or adds to it. */
  kind: "rebuild" | "update";
  /** A sentence or two for the learner, written with a rebuild. */
  summary: string | null;
  added: { id: number; title: string }[];
  removed: { id: number; title: string }[];
  /** Lessons that are still there with different text. */
  changed: { id: number; title: string }[];
  /** One entry for every lesson of the newer version. */
  links: LessonLink[];
}

export function lessonDigest(lesson: Pick<Lesson, "content" | "objectives" | "exercise">): string {
  const exercise = lesson.exercise
    ? { title: lesson.exercise.title, instructions: lesson.exercise.instructions, starter: lesson.exercise.starterCode ?? null }
    : null;
  return createHash("sha256")
    .update(JSON.stringify({ content: lesson.content, objectives: lesson.objectives, exercise }))
    .digest("hex");
}

export function briefLessons(phases: { lessons: Lesson[] }[]): LessonBrief[] {
  return phases.flatMap((p) =>
    p.lessons.map((l) => ({ id: l.id, title: l.title, objectives: l.objectives ?? [], digest: lessonDigest(l) })),
  );
}

const titleKey = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Lessons matched by title: the same lesson when only its text changed, which
 * is every update (a review fix, a figure, audio), and the lessons a rebuild
 * kept. A lesson with no match is new.
 */
export function linkByTitle(prev: LessonBrief[], next: LessonBrief[]): LessonLink[] {
  const byTitle = new Map<string, number>();
  for (const l of prev) if (!byTitle.has(titleKey(l.title))) byTitle.set(titleKey(l.title), l.id);
  const taken = new Set<number>();
  return next.map((l) => {
    const same = prev.find((p) => p.id === l.id && titleKey(p.title) === titleKey(l.title));
    const id = same?.id ?? byTitle.get(titleKey(l.title));
    if (id === undefined || taken.has(id)) return { to: l.id, from: [], newMaterial: true };
    taken.add(id);
    return { to: l.id, from: [id], newMaterial: false };
  });
}

/**
 * Keep only links that name real lessons, one entry per new lesson, in its
 * order. A lesson the links leave out comes back as new.
 */
export function cleanLinks(prev: LessonBrief[], next: LessonBrief[], links: LessonLink[]): LessonLink[] {
  const known = new Set(prev.map((l) => l.id));
  const given = new Map<number, LessonLink>();
  for (const k of links) if (!given.has(k.to)) given.set(k.to, k);
  return next.map((l) => {
    const k = given.get(l.id);
    const from = [...new Set((k?.from ?? []).filter((id) => known.has(id)))].sort((a, b) => a - b);
    return { to: l.id, from, newMaterial: from.length === 0 || Boolean(k?.newMaterial) };
  });
}

export function describeChanges(input: {
  from: string;
  kind: VersionChanges["kind"];
  prev: LessonBrief[];
  next: LessonBrief[];
  links: LessonLink[];
  summary?: string | null;
}): VersionChanges {
  const { prev, next } = input;
  const links = cleanLinks(prev, next, input.links);
  const old = new Map(prev.map((l) => [l.id, l]));
  const used = new Set(links.flatMap((k) => k.from));
  const brief = (l: LessonBrief) => ({ id: l.id, title: l.title });
  return {
    from: input.from,
    kind: input.kind,
    summary: input.summary?.trim() || null,
    added: next.filter((l) => links.find((k) => k.to === l.id)!.from.length === 0).map(brief),
    removed: prev.filter((l) => !used.has(l.id)).map(brief),
    changed: next
      .filter((l) => {
        const from = links.find((k) => k.to === l.id)!.from;
        return from.length > 0 && !from.some((id) => old.get(id)?.digest === l.digest);
      })
      .map(brief),
    links,
  };
}

/**
 * Two steps as one: links from A to B, then B to C, give C's lessons in terms
 * of A's. A lesson that drew on one B had added comes out with new material.
 */
export function composeLinks(first: LessonLink[], second: LessonLink[]): LessonLink[] {
  const viaB = new Map(first.map((k) => [k.to, k]));
  return second.map((k) => {
    const steps = k.from.map((b) => viaB.get(b));
    const from = [...new Set(steps.flatMap((s) => s?.from ?? []))].sort((a, b) => a - b);
    const fresh = k.newMaterial || steps.some((s) => !s || s.newMaterial || s.from.length === 0);
    return { to: k.to, from, newMaterial: from.length === 0 || fresh };
  });
}

export interface ProgressPlace {
  currentLesson: number;
  completedLessons: number[];
  skippedLessons: number[];
}

/**
 * A learner's place, carried to the newer version. `order` is the newer
 * version's lessons in course order.
 */
export function carryProgress(p: ProgressPlace, links: LessonLink[], order: number[]): ProgressPlace {
  const done = new Set(p.completedLessons);
  const skipped = new Set(p.skippedLessons);
  const all = (k: LessonLink, set: Set<number>) => !k.newMaterial && k.from.length > 0 && k.from.every((id) => set.has(id));
  const byId = new Map(links.map((k) => [k.to, k]));
  const completedLessons = order.filter((id) => byId.has(id) && all(byId.get(id)!, done));
  const skippedLessons = order.filter(
    (id) => byId.has(id) && !completedLessons.includes(id) && all(byId.get(id)!, skipped),
  );
  const finished = new Set([...completedLessons, ...skippedLessons]);
  // Where they were, if that lesson is still there and not finished; else the
  // first lesson they have not finished.
  const here = order.find((id) => byId.get(id)?.from.includes(p.currentLesson) && !finished.has(id));
  const currentLesson = here ?? order.find((id) => !finished.has(id)) ?? order.at(-1) ?? 1;
  return { currentLesson, completedLessons, skippedLessons };
}

/**
 * A learner's finished lesson checks, carried to the newer version. A check
 * goes with its lesson when that lesson became exactly one new lesson that
 * teaches nothing new; any other lesson's checks start over.
 */
export function carryChecks<T extends { lessonId: number }>(rows: T[], links: LessonLink[]): T[] {
  const targets = new Map<number, number[]>();
  for (const k of links) {
    if (k.newMaterial || k.from.length !== 1) continue;
    const from = k.from[0]!;
    targets.set(from, [...(targets.get(from) ?? []), k.to]);
  }
  return rows.flatMap((r) => {
    const to = targets.get(r.lessonId);
    return to?.length === 1 ? [{ ...r, lessonId: to[0]! }] : [];
  });
}
