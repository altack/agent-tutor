/**
 * Phase checkpoints: a few multiple-choice questions at the end of each phase,
 * written by the builder from the phase's finished lessons.
 *
 * Shown on the phase's last lesson (components/player/checkpoint.tsx) as
 * practice: marked on the spot, with the why, and nothing recorded. Stored as
 * the phase's `quiz` in the snapshot, in the shape `checkpointQuestions`
 * accepts; a phase whose questions do not survive it gets no checkpoint.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { Phase, Quiz } from "./types";
import { callTool, mapLimit } from "./tool-call";
import { checkpointQuestions } from "./checkpoint";
import { MENTOR_VOICE } from "./lesson-style";

const QUIZ_MODEL = process.env.BUILDER_WRITE_MODEL ?? "claude-opus-5-5";
const QUIZ_CONCURRENCY = 3;
/** Per lesson in the prompt: the questions need the ideas, not every word. */
const LESSON_CHARS = 14_000;

const QUIZ_TOOL: Anthropic.Tool = {
  name: "submitCheckpoint",
  description: "Return the phase's checkpoint questions. Call this exactly once.",
  input_schema: {
    type: "object",
    properties: {
      questions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            question: {
              type: "string",
              description: "Markdown. One sentence, optionally followed by a short fenced code block (with its language).",
            },
            options: {
              type: "array",
              items: { type: "string" },
              description: "Three or four short options, inline markdown (backticks for code).",
            },
            correct: { type: "integer", description: "Index of the right option, from 0." },
            explanation: {
              type: "string",
              description: "One or two sentences: why the right answer is right, and what the tempting wrong one misses.",
            },
          },
          required: ["question", "options", "correct", "explanation"],
          additionalProperties: false,
        },
      },
    },
    required: ["questions"],
    additionalProperties: false,
  },
};

async function writeCheckpoint(
  phase: Phase,
  courseName: string,
  audience: string,
): Promise<Quiz | null> {
  const lessons = phase.lessons
    .map((l) => `<lesson id="${l.id}" title="${l.title.replace(/"/g, "'")}">\n${l.content.slice(0, LESSON_CHARS)}\n</lesson>`)
    .join("\n\n");
  const out = await callTool({
    model: QUIZ_MODEL,
    maxTokens: 24_000,
    tool: QUIZ_TOOL,
    system: [
      `You write the end-of-phase checkpoint of "${courseName}", for ${audience}.`,
      "Four to six multiple-choice questions on the phase just finished. It is practice, not an",
      "exam: it helps the learner see what stuck and what to revisit.",
      "",
      "- Ask about understanding, not recall of wording: predict what code does, pick the right",
      "  call for a situation, spot the bug, choose between two approaches.",
      "- Cover the phase's main ideas, one question each, in the order they were taught.",
      "- Everything comes from the lessons below; nothing they did not teach.",
      "- Wrong options are the mistakes a learner really makes, never jokes or obvious fillers.",
      "  Vary which position holds the right answer.",
      "- Explanations are kind and specific: why it's right, and what the tempting option misses.",
      "",
      MENTOR_VOICE,
    ].join("\n"),
    prompt: `Phase: ${phase.title}\n\n${lessons}`,
  });

  const raw = Array.isArray(out.questions) ? (out.questions as Record<string, unknown>[]) : [];
  const quiz: Quiz = {
    questions: raw.map((q, i) => ({
      id: `p${phase.id}-q${i + 1}`,
      type: "multiple-choice" as const,
      question: String(q.question ?? ""),
      options: Array.isArray(q.options) ? q.options.map(String) : [],
      correct: Number(q.correct),
      explanation: String(q.explanation ?? ""),
    })),
  };
  // Keep only what the checkpoint can show; fewer than three is not a checkpoint.
  const kept = new Set(checkpointQuestions(quiz).map((q) => q.id));
  quiz.questions = quiz.questions.filter((q) => kept.has(q.id));
  return quiz.questions.length >= 3 ? quiz : null;
}

/** Write a checkpoint for every phase. Mutates the phases. */
export async function writeCheckpoints(input: {
  phases: Phase[];
  courseName: string;
  audience: string;
  log: (line: string) => void;
}): Promise<number> {
  const phases = input.phases.filter((p) => p.lessons.length > 0);
  if (phases.length === 0) return 0;
  input.log(`checkpoints: writing ${phases.length}, ${QUIZ_CONCURRENCY} at a time`);
  let written = 0;
  await mapLimit(phases, QUIZ_CONCURRENCY, async (phase) => {
    try {
      const quiz = await writeCheckpoint(phase, input.courseName, input.audience);
      if (!quiz) {
        input.log(`  checkpoint for "${phase.title}": left out (too few usable questions)`);
        return;
      }
      phase.quiz = quiz;
      written++;
      input.log(`  checkpoint for "${phase.title}": ${quiz.questions.length} questions`);
    } catch (err) {
      input.log(`  checkpoint for "${phase.title}": failed (${err instanceof Error ? err.message : String(err)})`);
    }
  });
  return written;
}
