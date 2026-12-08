import { browseCourses, type CourseCard } from "@/lib/discovery";

/** Stopwords out, longest words first: a crude but predictable way to turn a
 *  sentence into something the LIKE-based search can actually match. */
const STOP = new Set(
  ("a an the and or but for to of in on with from about into i me my we you your it its" +
    " want wants wanted need needs learn learning teach teaches teaching help me how what" +
    " enough before after so that this these those be am is are was were do does did" +
    " can could would should will just really very much more most some any understand").split(/\s+/),
);

export function keywords(goal: string): string[] {
  return Array.from(
    new Set(
      goal
        .toLowerCase()
        .replace(/[^a-z0-9\s+#.-]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOP.has(w)),
    ),
  )
    .sort((a, b) => b.length - a.length)
    .slice(0, 5);
}

/**
 * Published courses that look close to a goal.
 *
 * Matching first is the honest order: a build takes minutes and adds another
 * entry to the catalogue, so if something already covers the goal the learner
 * should see it before committing. The goal is a sentence and the index is not
 * built for sentences, so its most distinctive words are searched instead.
 */
export async function matchCourses(goal: string, limit = 3): Promise<CourseCard[]> {
  const terms = keywords(goal).slice(0, 3);
  if (terms.length === 0) return [];
  const found = await Promise.all(terms.map((t) => browseCourses({ q: t, limit: 6 })));
  // A course hit by more of the goal's words ranks above one hit by fewer.
  const score = new Map<string, { card: CourseCard; hits: number }>();
  for (const list of found) {
    for (const card of list) {
      const entry = score.get(card.id);
      if (entry) entry.hits++;
      else score.set(card.id, { card, hits: 1 });
    }
  }
  return [...score.values()]
    .sort((a, b) => b.hits - a.hits)
    .slice(0, limit)
    .map((e) => e.card);
}
