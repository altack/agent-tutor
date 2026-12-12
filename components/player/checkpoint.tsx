"use client";

import { useState } from "react";
import { ArrowRightIcon, ChalkboardTeacherIcon, ArrowCounterClockwiseIcon, FlagIcon } from "@phosphor-icons/react/dist/ssr";
import { Markdown } from "@/components/markdown";
import type { CheckpointView } from "@/lib/course/checkpoint";
import type { SavedCheck } from "@/lib/course/check-result";

const KEYS = "ABCDEF";


/**
 * The picks of a checkpoint finished before, in question order, if they
 * still fit its questions. A corrected question set starts over.
 */
function savedPicks(saved: SavedCheck | null, questions: CheckpointView["questions"]): number[] | null {
  if (!saved) return null;
  const byId = new Map(
    saved.answers.flatMap((a) => {
      const { question, pick } = (a ?? {}) as { question?: unknown; pick?: unknown };
      return typeof question === "string" && typeof pick === "number" ? [[question, pick] as const] : [];
    }),
  );
  const picks = questions.map((q) => byId.get(q.id));
  return picks.every((p, i) => p !== undefined && p >= 0 && p < questions[i]!.options.length)
    ? (picks as number[])
    : null;
}

/**
 * The end-of-phase checkpoint. Practice, so it is kind: one question at a
 * time, the why right after each answer, a score that says what to do next,
 * and the misses handed to the tutor only if the learner asks. A finished one
 * is kept, and opens on its result.
 */
export function Checkpoint({
  checkpoint,
  saved,
  onAskTutor,
  onFinish,
  onShared,
}: {
  checkpoint: CheckpointView;
  /** Absent outside a learner's session, such as the dev preview. */
  saved?: SavedCheck | null;
  onAskTutor: (text: string) => void;
  onFinish?: (answers: { question: string; pick: number }[], result: { score: number; total: number }) => void;
  onShared?: () => void;
}) {
  const { questions } = checkpoint;
  const [before] = useState(() => savedPicks(saved ?? null, questions));
  const [started, setStarted] = useState(before !== null);
  const [at, setAt] = useState(before ? questions.length : 0);
  const [picks, setPicks] = useState<number[]>(before ?? []);

  const picked = picks[at];
  const q = questions[at];
  const done = started && picks.length === questions.length && at >= questions.length;
  const score = picks.filter((p, i) => p === questions[i]?.correct).length;
  const minutes = Math.max(2, Math.round(questions.length * 0.6));

  const restart = () => {
    setPicks([]);
    setAt(0);
    setStarted(true);
  };

  if (!started) {
    return (
      <section className="play-ck" aria-label={`Checkpoint: ${checkpoint.phaseTitle}`}>
        <span className="play-ck-badge" aria-hidden="true">
          <FlagIcon size={18} weight="fill" />
        </span>
        <div className="play-ck-intro">
          <span className="ui-kicker">Checkpoint · {checkpoint.phaseTitle}</span>
          <strong>{questions.length} quick questions on this phase</strong>
          <span>About {minutes} minutes. Just for you: the tutor sees it only if you share it.</span>
        </div>
        <button type="button" className="ui-btn primary" onClick={() => setStarted(true)}>
          Start <ArrowRightIcon size={14} weight="bold" />
        </button>
      </section>
    );
  }

  if (done) {
    const misses = questions.filter((qq, i) => picks[i] !== qq.correct);
    const all = misses.length === 0;
    const most = score / questions.length >= 0.6;
    return (
      <section className="play-ck is-open" aria-label="Checkpoint result">
        <div className="play-ck-result">
          <span className={`play-ck-score${all ? " ok" : ""}`}>
            <span>
              {score}
              <small>/{questions.length}</small>
            </span>
          </span>
          <div>
            <strong>
              {all ? "Clean sweep. This phase is yours." : most ? "Solid work." : "Good thing we checked."}
            </strong>
            <span>
              {all
                ? "On to the next one whenever you're ready."
                : most
                  ? `${misses.length === 1 ? "One is" : `${misses.length} are`} worth another look.`
                  : "These ideas are worth another pass, and that's normal at this point."}
            </span>
          </div>
        </div>
        {!all && (
          <ul className="play-ck-misses">
            {misses.map((m) => (
              <li key={m.id}>
                <Markdown inline>{m.question.split("\n")[0]!}</Markdown>
              </li>
            ))}
          </ul>
        )}
        <div className="play-ck-actions">
          {!all && (
            <button
              type="button"
              className="ui-btn primary sm"
              onClick={() => {
                onShared?.();
                onAskTutor(
                  [
                    `I did the checkpoint for "${checkpoint.phaseTitle}" and got ${score} of ${questions.length}. ` +
                      "Can we go over the ones I missed, one at a time?",
                    // The whole question, code included: the tutor has not
                    // seen the quiz, and a first line alone can be "What does
                    // this log?".
                    ...misses.map((m) => {
                      const i = questions.indexOf(m);
                      return (
                        `**${m.question.split("\n")[0]}**${m.question.includes("\n") ? `\n${m.question.slice(m.question.indexOf("\n") + 1)}` : ""}\n\n` +
                        `I picked: ${m.options[picks[i]!]}. The answer: ${m.options[m.correct]}.`
                      );
                    }),
                  ].join("\n\n"),
                );
              }}
            >
              <ChalkboardTeacherIcon size={14} weight="fill" /> Go over these with my tutor
            </button>
          )}
          <button type="button" className="ui-btn ghost sm" onClick={restart}>
            <ArrowCounterClockwiseIcon size={14} weight="bold" /> Try again
          </button>
        </div>
      </section>
    );
  }

  if (!q) return null;
  const right = picked === q.correct;
  return (
    <section className="play-ck is-open" aria-label={`Checkpoint question ${at + 1} of ${questions.length}`}>
      <div className="play-ck-head">
        <span className="ui-kicker">Checkpoint · {checkpoint.phaseTitle}</span>
        <span className="play-ck-dots" aria-hidden="true">
          {questions.map((qq, i) => (
            <span
              key={qq.id}
              className={
                i < picks.length ? (picks[i] === qq.correct ? "ok" : "bad") : i === at ? "now" : undefined
              }
            />
          ))}
        </span>
        <span className="play-ck-count">
          {at + 1} / {questions.length}
        </span>
      </div>
      <div className="play-ck-q" key={q.id}>
        <Markdown>{q.question}</Markdown>
      </div>
      <div className="play-ck-options" role="group" aria-label="Answers">
        {q.options.map((o, i) => {
          const state =
            picked === undefined ? "" : i === q.correct ? "correct" : i === picked ? "wrong" : "dim";
          return (
            <button
              key={i}
              type="button"
              className={`play-ck-option ${state}`}
              disabled={picked !== undefined}
              aria-pressed={picked === i}
              onClick={() => setPicks((p) => [...p.slice(0, at), i])}
            >
              <span className="play-ck-key">{KEYS[i]}</span>
              <span className="play-ck-label">
                <Markdown inline>{o}</Markdown>
              </span>
            </button>
          );
        })}
      </div>
      {picked !== undefined && (
        <div className={`play-ck-why ${right ? "ok" : "bad"}`} role="status">
          <div>
            <strong>{right ? "Yes, that's it." : `Not quite. It's ${KEYS[q.correct]}.`}</strong>
            <Markdown>{q.explanation}</Markdown>
          </div>
          <button
            type="button"
            className="ui-btn primary sm"
            autoFocus
            onClick={() => {
              setAt(at + 1);
              if (at + 1 === questions.length) {
                onFinish?.(
                  questions.map((qq, i) => ({ question: qq.id, pick: picks[i]! })),
                  { score, total: questions.length },
                );
              }
            }}
          >
            {at === questions.length - 1 ? "See how I did" : "Next"} <ArrowRightIcon size={14} weight="bold" />
          </button>
        </div>
      )}
    </section>
  );
}
