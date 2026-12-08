"use client";

import { useState } from "react";
import {
  ArrowClockwiseIcon,
  ChatCircleTextIcon,
  CheckCircleIcon,
  CodeIcon,
  LightbulbIcon,
  PlayIcon,
  TerminalWindowIcon,
  WarningCircleIcon,
  XCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { WidgetEvent } from "@/components/arrow-island";
import { CodeEditor } from "@/components/code-editor";
import { Markdown } from "@/components/markdown";
import { Island } from "@/components/player/island";
import type { ExerciseView } from "@/app/actions/course";
import type { WidgetMount } from "@/components/session-shell";

/** What the shell knows about the exercise the learner last ran. */
export interface ExerciseRun {
  exerciseId: string;
  /** A turn is in flight. Cleared when the turn ends, result or not. */
  running: boolean;
  result: {
    outcome: "passed" | "failed" | "timeout" | "oom" | "crash";
    passed: boolean;
    tests: { name: string; passed: boolean; message?: string }[];
    stdout: string;
    stderr: string;
    durationMs: number;
  } | null;
}

export interface ExerciseCardProps {
  exercise: ExerciseView;
  lessonId: number;
  /** Only ever the run for THIS exercise; the card filters by id. */
  run: ExerciseRun | null;
  /**
   * A widget the tutor addressed to this exercise. "What do you expect this to
   * print?" is worth asking beside the editor, not in the chat.
   */
  check: WidgetMount | null;
  onWidgetEvent: (event: WidgetEvent, widgetTitle: string, widgetId?: string) => void;
  onSubmit: (exerciseId: string, code: string) => void;
  onAskTutor: (text: string) => void;
}

/**
 * Write, run, read the results.
 *
 * The submit path is deliberately the tutor's, not a private endpoint: Run
 * sends an `exercise_submit` turn, the tutor calls `evaluateExercise`, and the
 * grader's verdict comes back as a stream event this card draws while the same
 * tutor talks about it. A second, quieter grading route would let the tutor be
 * told a submission passed while saying otherwise.
 */
export function ExerciseCard({
  exercise,
  lessonId,
  run,
  check,
  onWidgetEvent,
  onSubmit,
  onAskTutor,
}: ExerciseCardProps) {
  // The learner's own last attempt beats the course's scaffold.
  const [code, setCode] = useState(() => exercise.lastSubmission?.code ?? exercise.starterCode);
  const [hintsShown, setHintsShown] = useState(0);
  const [showOutput, setShowOutput] = useState(false);

  // The lesson view keys this component by exercise id, so moving lessons
  // remounts it and the state above starts over.
  const exerciseId = exercise.id;
  const mine = run?.exerciseId === exerciseId ? run : null;
  const running = mine?.running ?? false;
  const result = mine?.result ?? null;

  // A turn that finished without a verdict is not a pass: the sandbox being
  // offline looks exactly like this, and so does a tutor answering in prose.
  const ranWithoutResult = mine !== null && !running && result === null;

  const last = exercise.lastSubmission;
  const state = result ? (result.passed ? "passed" : "failed") : running ? "running" : last ? (last.passed ? "passed" : "failed") : "new";

  return (
    <section className="play-exercise" aria-label="Exercise" data-state={state}>
      <header className="play-exercise-head">
        <span className="ui-chip-icon play-exercise-icon" aria-hidden="true">
          <CodeIcon size={18} weight="bold" />
        </span>
        <span className="play-exercise-heading">
          <span className="ui-kicker">Exercise</span>
          <h2>{exercise.title}</h2>
        </span>
        <span className={`ui-badge ${state === "passed" ? "ok" : state === "failed" ? "bad" : ""}`}>
          {state === "passed" ? "Passed" : state === "failed" ? "Not passing yet" : state === "running" ? "Running" : "Not tried"}
        </span>
      </header>

      <div className="play-exercise-brief">
        <Markdown>{exercise.instructions}</Markdown>
      </div>

      {check && (
        <Island
          kind="tutor"
          title={check.title}
          label={check.key === 0 ? "Restored" : "From the tutor"}
          source={check.source}
          context={check.context}
          remountKey={check.key}
          widgetId={check.id}
          onEvent={(e) => onWidgetEvent(e, check.title, check.id)}
        />
      )}

      <div className="play-editor" data-running={running || undefined}>
        <div className="play-editor-bar">
          <span className="play-editor-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="play-editor-name">solution</span>
          <kbd className="ui-kbd">Ctrl</kbd>
          <kbd className="ui-kbd">Enter</kbd>
          <span className="play-editor-hint">to run</span>
        </div>
        <CodeEditor
          value={code}
          onChange={setCode}
          onSubmit={() => !running && onSubmit(exerciseId, code)}
          readOnly={running}
          ariaLabel={`Your solution to ${exercise.title}`}
        />
      </div>

      <div className="play-exercise-actions">
        <button
          type="button"
          className="ui-btn primary"
          disabled={running || code.trim().length === 0}
          onClick={() => onSubmit(exerciseId, code)}
        >
          {running ? <span className="play-spinner light" aria-hidden="true" /> : <PlayIcon size={14} weight="fill" />}
          {running ? "Running the tests" : "Run the tests"}
        </button>
        <button
          type="button"
          className="ui-btn ghost"
          disabled={running || code === exercise.starterCode}
          onClick={() => setCode(exercise.starterCode)}
          title="Back to the code this exercise started from"
        >
          <ArrowClockwiseIcon size={14} />
          Reset
        </button>
        <span className="play-grow" />
        {exercise.hints.length > 0 && hintsShown < exercise.hints.length && (
          <button type="button" className="ui-btn ghost" onClick={() => setHintsShown((n) => n + 1)}>
            <LightbulbIcon size={14} />
            {hintsShown === 0 ? `Hint (${exercise.hints.length})` : `Next hint (${exercise.hints.length - hintsShown} left)`}
          </button>
        )}
        <button
          type="button"
          className="ui-btn ghost"
          onClick={() =>
            onAskTutor(`I'm stuck on the exercise for lesson ${lessonId}. Walk me through it without giving me the answer.`)
          }
        >
          <ChatCircleTextIcon size={14} />
          I&rsquo;m stuck
        </button>
      </div>

      {hintsShown > 0 && (
        <ol className="play-hints">
          {exercise.hints.slice(0, hintsShown).map((hint, i) => (
            <li key={hint} className="ui-rise">
              <span className="play-hint-n">Hint {i + 1}</span>
              <p>{hint}</p>
            </li>
          ))}
        </ol>
      )}

      {ranWithoutResult && (
        <p className="play-alert warn" role="status">
          <WarningCircleIcon size={16} weight="fill" />
          <span>
            <strong>No test results came back.</strong> The tutor answered without running the grader; its reply says why.
          </span>
        </p>
      )}

      {result && <Results result={result} showOutput={showOutput} onShowOutput={() => setShowOutput((v) => !v)} />}

      {!result && !running && last && (
        <p className="play-exercise-last">
          Last attempt {last.passed ? "passed" : "did not pass"} · {new Date(last.submittedAt).toLocaleString()}
          {last.durationMs !== null && ` · ${formatMs(last.durationMs)}`}
        </p>
      )}
    </section>
  );
}

type Outcome = NonNullable<ExerciseRun["result"]>["outcome"];

const OUTCOME_COPY: Record<Outcome, string> = {
  passed: "All tests passed",
  failed: "Some tests failed",
  timeout: "The run timed out",
  oom: "The run ran out of memory",
  crash: "The run crashed before the tests finished",
};

function Results({
  result,
  showOutput,
  onShowOutput,
}: {
  result: NonNullable<ExerciseRun["result"]>;
  showOutput: boolean;
  onShowOutput: () => void;
}) {
  const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
  const failed = result.tests.filter((t) => !t.passed).length;

  return (
    <div className="play-results ui-rise" data-passed={result.passed || undefined} role="status" aria-live="polite">
      <div className="play-results-head">
        {result.passed ? <CheckCircleIcon size={20} weight="fill" /> : <XCircleIcon size={20} weight="fill" />}
        <strong>{OUTCOME_COPY[result.outcome]}</strong>
        <span className="play-results-meta">
          {result.tests.length > 0 && `${result.tests.length - failed}/${result.tests.length} · `}
          {formatMs(result.durationMs)}
        </span>
      </div>

      {result.tests.length > 0 ? (
        <ul className="play-tests">
          {result.tests.map((t, i) => (
            <li key={`${t.name}-${i}`} data-passed={t.passed || undefined}>
              {t.passed ? <CheckCircleIcon size={15} weight="fill" /> : <XCircleIcon size={15} weight="fill" />}
              <span>{t.name}</span>
              {t.message && <pre className="play-test-msg">{t.message}</pre>}
            </li>
          ))}
        </ul>
      ) : (
        // The grader falls back to exit-code semantics when the harness emits no
        // per-test line. A real grade, just a coarse one.
        <p className="play-results-note">This exercise&rsquo;s harness reported a single pass/fail rather than per-test results.</p>
      )}

      {output ? (
        <>
          <button type="button" className="play-results-toggle" aria-expanded={showOutput} onClick={onShowOutput}>
            <TerminalWindowIcon size={14} />
            {showOutput ? "Hide output" : "Show output"}
          </button>
          {showOutput && <pre className="play-output">{output}</pre>}
        </>
      ) : (
        // npm's --silent swallows its own reason for failing along with its noise,
        // so a missing entrypoint fails mutely. Say so instead of a blank space.
        <p className="play-results-note">The harness produced no output.</p>
      )}
    </div>
  );
}

function formatMs(ms: number): string {
  return ms < 1_000 ? `${ms} ms` : `${(ms / 1_000).toFixed(1)} s`;
}
