import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { promises as fs } from "node:fs";
import path from "node:path";
import { LessonPreview, type PreviewLesson } from "@/components/dev/lesson-preview";
import { checkpointQuestions } from "@/lib/course/checkpoint";
import { loadSnapshot, readLesson } from "@/lib/course/snapshot";
import type { Phase } from "@/lib/course/types";
import { WIDGET_RECIPES } from "@/lib/tutor/recipes";

export const metadata: Metadata = { title: "Lesson blocks" };

/** A phase's lessons as the preview shows them; the last carries the checkpoint. */
function previewLessons(phases: Phase[]): PreviewLesson[] {
  return phases.flatMap((phase) => {
    const questions = checkpointQuestions(phase.quiz);
    return phase.lessons.map((l, i) => ({
      id: l.id,
      title: l.title,
      content: l.content,
      widgets: (l.widgets ?? []).map((w) => ({ id: w.id, title: w.title, source: w.source })),
      exercise: l.exercise
        ? {
            title: l.exercise.title,
            instructions: l.exercise.instructions,
            starterCode: l.exercise.starterCode ?? "",
            graded: Boolean(l.exercise.testCode),
          }
        : null,
      checkpoint:
        i === phase.lessons.length - 1 && questions.length ? { phaseTitle: phase.title, questions } : null,
    }));
  });
}

/**
 * Lessons as a learner sees them, without a session. `?course=<id>[&v=<version>]`
 * shows a published course; otherwise data/dev-lesson.json (a builder trial,
 * `{ phase }`) when present; otherwise a sample with every lesson block. A
 * development aid: absent from production.
 */
export default async function LessonPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const { course, v } = await searchParams;
  const sort = WIDGET_RECIPES.find((r) => r.name === "sort_rounds")!;

  let lessons: PreviewLesson[] | null = null;
  if (typeof course === "string") {
    const snapshot = await loadSnapshot(course, typeof v === "string" ? v : undefined);
    // The index holds lesson stubs; each body is its own file.
    const phases = await Promise.all(
      snapshot.phases.map(async (p) => ({
        ...p,
        lessons: await Promise.all(p.lessons.map((l) => readLesson(snapshot, l.id))),
      })),
    );
    lessons = previewLessons(phases);
  } else {
    try {
      const raw = await fs.readFile(path.join(process.cwd(), "data", "dev-lesson.json"), "utf8");
      lessons = previewLessons([(JSON.parse(raw) as { phase: Phase }).phase]);
    } catch {
      // No trial build on disk: the built-in sample.
    }
  }
  return <LessonPreview widgetSource={sort.source} built={lessons} />;
}
