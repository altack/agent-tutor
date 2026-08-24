import type { Course } from "@/lib/db/schema";
import type { CourseSnapshot } from "@/lib/course/types";

/**
 * Pre-publish checks.
 *
 * Every finding below is derived from something actually in the snapshot or the
 * course row. There is no score, because a number out of a hundred implies a
 * scoring model that could be explained, and there isn't one. Findings are
 * grouped by what they cost the learner instead.
 */

export type Severity = "must" | "should" | "could";

export interface Finding {
  id: string;
  severity: Severity;
  title: string;
  why: string;
  /** Where to go to fix it, relative to the course in Studio. */
  href: string;
  action: string;
}

export interface ReviewInput {
  course: Course;
  snapshot: CourseSnapshot | null;
  sourceCount: number;
  /** Source uris registered against the course, for the unused-material check. */
  sourceUris: string[];
  sourceTitles: Map<string, string>;
}

const SHORT_LESSON_CHARS = 400;
const LONG_LESSON_MINUTES = 30;

export function reviewCourse(input: ReviewInput): Finding[] {
  const { course, snapshot, sourceCount, sourceUris, sourceTitles } = input;
  const base = `/studio/${course.id}`;
  const out: Finding[] = [];

  // --- Blocking ------------------------------------------------------------

  if (sourceCount === 0) {
    out.push({
      id: "no-sources",
      severity: "must",
      title: "No source material",
      why: "Lessons are written only from sources, so there is nothing to build from.",
      href: `${base}/sources`,
      action: "Add a source",
    });
  }

  if (!course.currentVersion) {
    out.push({
      id: "not-built",
      severity: "must",
      title: "Not built yet",
      why: "The curriculum has not been generated, so there is nothing to publish or teach.",
      href: `${base}/sources`,
      action: "Run a build",
    });
  }

  if (course.description.trim().length < 40) {
    out.push({
      id: "thin-description",
      severity: "must",
      title: "Description is too short to be useful",
      why: "This is the only text a learner sees before committing to the course.",
      href: base,
      action: "Edit the description",
    });
  }

  // --- Worth fixing --------------------------------------------------------

  if (course.tags.length === 0) {
    out.push({
      id: "no-tags",
      severity: "should",
      title: "No subject tags",
      why: "Tags are how this course is found by subject and how related work is grouped.",
      href: base,
      action: "Add tags",
    });
  }

  if (snapshot) {
    const lessons = snapshot.phases.flatMap((p) => p.lessons);

    const empty = lessons.filter((l) => (l.content ?? "").trim().length < SHORT_LESSON_CHARS);
    if (empty.length > 0) {
      out.push({
        id: "thin-lessons",
        severity: "should",
        title: `${empty.length} lesson${empty.length === 1 ? " is" : "s are"} nearly empty`,
        why: `Under ${SHORT_LESSON_CHARS} characters of body. Usually it means the mapped sources did not cover the objective.`,
        href: `${base}/curriculum`,
        action: "Review those lessons",
      });
    }

    const noObjectives = lessons.filter((l) => (l.objectives ?? []).length === 0);
    if (noObjectives.length > 0) {
      out.push({
        id: "no-objectives",
        severity: "should",
        title: `${noObjectives.length} lesson${noObjectives.length === 1 ? "" : "s"} with no stated outcome`,
        why: "Learners see objectives before the body. Without them a lesson has no visible point.",
        href: `${base}/curriculum`,
        action: "Review the curriculum",
      });
    }

    const withExercise = lessons.filter((l) => Boolean(l.exercise));
    if (withExercise.length === 0 && lessons.length > 0) {
      out.push({
        id: "no-exercises",
        severity: "should",
        title: "Nothing to practise",
        why: "No lesson has an exercise, so the course can only be read, never attempted.",
        href: `${base}/curriculum`,
        action: "Ask the next build for exercises",
      });
    }

    // Unused material: a source registered against the course that no lesson
    // says it was written from.
    const used = new Set(lessons.flatMap((l) => l.sources ?? []));
    const unused = sourceUris.filter((u) => !used.has(u));
    if (used.size > 0 && unused.length > 0) {
      const names = unused
        .slice(0, 3)
        .map((u) => sourceTitles.get(u) ?? u)
        .join(", ");
      out.push({
        id: "unused-sources",
        severity: "should",
        title: `${unused.length} source${unused.length === 1 ? "" : "s"} not used by any lesson`,
        why: `Nothing was written from ${names}${unused.length > 3 ? " and others" : ""}. Either it is off-topic or the plan missed it.`,
        href: `${base}/sources`,
        action: "Check the sources",
      });
    }

    // Uneven phases. Compared against the median rather than the mean, so one
    // huge phase does not excuse itself by dragging the average up.
    const sizes = snapshot.phases.map((p) => p.lessons.length).sort((a, b) => a - b);
    const median = sizes.length ? (sizes[Math.floor(sizes.length / 2)] ?? 0) : 0;
    const lopsided = snapshot.phases.filter(
      (p) => median > 0 && p.lessons.length > median * 2.5,
    );
    if (lopsided.length > 0 && snapshot.phases.length > 2) {
      out.push({
        id: "uneven-phases",
        severity: "should",
        title: "One phase is much longer than the rest",
        why: `"${lopsided[0]?.title}" has ${lopsided[0]?.lessons.length} lessons against a typical ${median}. Long phases feel like no progress is being made.`,
        href: `${base}/curriculum`,
        action: "Rebalance in the next build",
      });
    }

    const overlong = lessons.filter((l) => (l.estimatedMinutes ?? 0) > LONG_LESSON_MINUTES);
    if (overlong.length > 0) {
      out.push({
        id: "long-lessons",
        severity: "could",
        title: `${overlong.length} lesson${overlong.length === 1 ? "" : "s"} over ${LONG_LESSON_MINUTES} minutes`,
        why: "Long lessons are where people stop. Splitting them usually costs nothing.",
        href: `${base}/curriculum`,
        action: "Consider splitting",
      });
    }

    if (snapshot.phases.length === 1 && lessons.length > 6) {
      out.push({
        id: "one-phase",
        severity: "could",
        title: "Everything sits in a single phase",
        why: "Phases are the only structure a learner sees in the rail. One phase reads as one long list.",
        href: `${base}/curriculum`,
        action: "Ask for phases in the next build",
      });
    }
  }

  // --- Nice to have --------------------------------------------------------

  if (course.tags.length > 0 && course.tags.length < 3) {
    out.push({
      id: "few-tags",
      severity: "could",
      title: "Only a couple of tags",
      why: "Three or four gives the course more than one way to be found.",
      href: base,
      action: "Add another tag",
    });
  }

  if (!course.estimatedHours && course.currentVersion) {
    out.push({
      id: "no-hours",
      severity: "could",
      title: "No time estimate",
      why: "Learners filter on length more than on anything else except subject.",
      href: base,
      action: "Set an estimate",
    });
  }

  return out;
}

export const SEVERITY_LABEL: Record<Severity, string> = {
  must: "Fix before publishing",
  should: "Worth fixing",
  could: "Optional",
};

export function groupFindings(findings: Finding[]): [Severity, Finding[]][] {
  const order: Severity[] = ["must", "should", "could"];
  return order
    .map((s) => [s, findings.filter((f) => f.severity === s)] as [Severity, Finding[]])
    .filter(([, list]) => list.length > 0);
}
