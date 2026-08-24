/**
 * Revision requests, held in the browser until a build is asked for.
 *
 * A published snapshot is immutable and only the builder process can write one,
 * so there is no such thing as editing a lesson in place here. What a creator
 * can do is describe what should change and have the next version built that
 * way, which is what these are.
 *
 * They live in localStorage rather than in a new table because they are a draft
 * of one text field. The moment a build is requested they become
 * `build_jobs.instructions`, which is durable, auditable, and already the thing
 * the builder reads.
 */

export interface Revision {
  id: string;
  /** Human label shown in the list. */
  label: string;
  /** The sentence handed to the builder. */
  instruction: string;
  /** Lesson or phase this came from, for grouping in the UI. */
  scope?: string;
}

const key = (courseId: string) => `agent-tutor:revisions:${courseId}`;

export function readRevisions(courseId: string): Revision[] {
  try {
    const raw = localStorage.getItem(key(courseId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is Revision =>
        typeof r === "object" &&
        r !== null &&
        typeof (r as Revision).id === "string" &&
        typeof (r as Revision).instruction === "string",
    );
  } catch {
    return [];
  }
}

export function writeRevisions(courseId: string, list: Revision[]): void {
  try {
    localStorage.setItem(key(courseId), JSON.stringify(list.slice(0, 40)));
  } catch {
    /* private window; the list simply will not survive a reload */
  }
}

export function clearRevisions(courseId: string): void {
  try {
    localStorage.removeItem(key(courseId));
  } catch {
    /* nothing to do */
  }
}

/**
 * Fold the list into the instruction text the builder receives.
 *
 * `build_jobs.instructions` is capped at 2000 characters, so this stops adding
 * requests when it runs out of room and says how many were dropped rather than
 * silently truncating mid-sentence.
 */
export function foldIntoInstructions(base: string, list: Revision[], limit = 1_900): string {
  const head = base.trim();
  if (list.length === 0) return head;

  const lines: string[] = [];
  let used = head.length + 40;
  let dropped = 0;

  for (const r of list) {
    const line = `- ${r.instruction.trim()}`;
    if (used + line.length + 1 > limit) {
      dropped++;
      continue;
    }
    lines.push(line);
    used += line.length + 1;
  }

  const parts = [head, "Changes requested for this version:", ...lines].filter(Boolean);
  if (dropped > 0) {
    parts.push(`(${dropped} further request${dropped === 1 ? "" : "s"} did not fit.)`);
  }
  return parts.join("\n");
}
