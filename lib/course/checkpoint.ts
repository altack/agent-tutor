/**
 * A phase checkpoint: a few multiple-choice questions at the end of a phase,
 * written by the builder (lib/course/quiz.ts) and stored as the phase's
 * `quiz` in the snapshot.
 *
 * Practice, not an exam: it is answered in the reading pane, marked on the
 * spot with the why, and nothing is recorded. So the answers can travel to the
 * client, unlike an exercise's tests, which grade work that counts.
 */
import type { Quiz } from "./types";

export interface CheckpointQuestion {
  id: string;
  /** Markdown: may hold a short code block. */
  question: string;
  /** Markdown, inline. */
  options: string[];
  /** Index into options. */
  correct: number;
  explanation: string;
}

export interface CheckpointView {
  phaseTitle: string;
  questions: CheckpointQuestion[];
}

/**
 * The questions of a quiz a checkpoint can ask: multiple choice, with two to
 * six options, an answer that is one of them, and a why. Anything else a
 * model wrote is dropped rather than shown broken.
 */
export function checkpointQuestions(quiz: Quiz | undefined): CheckpointQuestion[] {
  const out: CheckpointQuestion[] = [];
  for (const q of quiz?.questions ?? []) {
    if (q.type !== "multiple-choice") continue;
    const options = Array.isArray(q.options) ? q.options.filter((o) => typeof o === "string" && o.trim()) : [];
    const correct = typeof q.correct === "number" ? q.correct : Number.NaN;
    if (typeof q.question !== "string" || !q.question.trim()) continue;
    if (options.length < 2 || options.length > 6 || options.length !== (q.options ?? []).length) continue;
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) continue;
    if (typeof q.explanation !== "string" || !q.explanation.trim()) continue;
    out.push({ id: String(q.id), question: q.question, options, correct, explanation: q.explanation });
  }
  return out;
}
