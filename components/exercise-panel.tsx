"use client";

import { useState } from "react";
import {
  ArrowClockwiseIcon,
  CheckCircleIcon,
  LightbulbIcon,
  PlayIcon,
  SparkleIcon,
  WarningCircleIcon,
  XCircleIcon,
} from "@phosphor-icons/react/dist/ssr";
import { ArrowIsland, type WidgetEvent } from "@/components/arrow-island";
import { CodeEditor } from "@/components/code-editor";
import { Markdown } from "@/components/markdown";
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

export interface ExercisePanelProps {
  exercise: ExerciseView;
  lessonId: number;
  /** Only ever the run for THIS exercise; the pane filters by id. */
  run: ExerciseRun | null;
  /**
   * A widget the tutor addressed to this exercise.
   *
   * Not every question about an exercise is answered by writing code. "Which of
   * these would you reach for first?" and "what do you expect this to print?"
   * are worth asking before the editor, and asking them in the chat dock means
   * the learner answers somewhere other than where they are working. This
   * mounts under the instructions instead.
   */
  check: WidgetMount | null;
  onWidgetEvent: (event: WidgetEvent, widgetTitle: string, widgetId?: string) => void;
  onSubmit: (exerciseId: string, code: string) => void;
  onAskTutor: (text: string) => void;
}

/**
 * Write, run, read the results.
 *
 * The submit path is deliberately the tutor's, not a private endpoint: pressing
 * Run sends an `exercise_submit` turn, the tutor calls `evaluateExercise`, and
 * the grader's verdict comes back as a stream event this panel draws while the
 * same tutor talks about it in the dock. A second, quieter grading route would
 * mean the tutor could be told a submission passed while saying otherwise, or
 * — worse — never hear about it at all and go on teaching past a learner who
 * is stuck.
 */
export function ExercisePanel({
  exercise,
  lessonId,
  run,
  check,
  onWidgetEvent,
  onSubmit,
  onAskTutor,
}: ExercisePanelProps) {
  // The learner's own last attempt beats the course's scaffold. Coming back to
  // a half-finished exercise and finding it reset to the starter is the kind of
  // loss that stops people trying things.
  const [code, setCode] = useState(
    () => exercise.lastSubmission?.code ?? exercise.starterCode,
  );
  const [hintsShown, setHintsShown] = useState(0);
  const [showOutput, setShowOutput] = useState(false);

  // A different exercise is a different panel: `LessonPane` keys this component
  // by exercise id, so moving lessons remounts it and the state above starts
  // over. No reset effect to keep in sync with the initialiser.
  const exerciseId = exercise.id;

  const mine = run?.exerciseId === exerciseId ? run : null;
  const running = mine?.running ?? false;
  const result = mine?.result ?? null;

  // A turn that finished without a verdict is not a pass. The sandbox being
  // offline looks exactly like this, and so does a tutor that answered in prose
  // instead of grading, so say so rather than leaving an empty panel.
  const ranWithoutResult = mine !== null && !running && result === null;

  return (
    <section className="exercise" aria-label="Exercise">
      <p className="nano faint exercise-eyebrow">Exercise</p>
      <h2 className="title-m">{exercise.title}</h2>
      {/* Instructions are authored as markdown — the seed course and the
          builder's own prompt both write `code` spans into them — so they get
          the same renderer the lesson body does rather than being printed with
          the backticks showing. */}
      <div className="exercise-instructions">
        <Markdown>{exercise.instructions}</Markdown>
      </div>

      {check && (
        <section className="island exercise-check" aria-label={`Interactive: ${check.title}`}>
          <div className="island-head">
            <SparkleIcon size={15} weight="fill" style={{ color: "var(--accent)" }} />
            <span className="island-title">{check.title}</span>
            <span className="spacer" />
            <span className="nano faint">
              {check.key === 0 ? "Restored" : "From the tutor"}
            </span>
          </div>
          <div className="island-body">
            <ArrowIsland
              key={check.key}
              source={check.source}
              context={check.context}
              onEvent={(e) => onWidgetEvent(e, check.title, check.id)}
            />
          </div>
        </section>
      )}

      <CodeEditor
        value={code}
        onChange={setCode}
        onSubmit={() => !running && onSubmit(exerciseId, code)}
        readOnly={running}
        ariaLabel={`Your solution to ${exercise.title}`}
      />

      <div className="exercise-actions">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={running || code.trim().length === 0}
          onClick={() => onSubmit(exerciseId, code)}
        >
          {/* The breathing dot is the house sign for "working" — same one the
              tutor dock uses. A second, different spinner would read as a
              second, different thing happening. */}
          {running ? (
            <span className="status status-live" aria-hidden="true" />
          ) : (
            <PlayIcon size={14} weight="fill" />
          )}
          {running ? "Running the tests" : "Run the tests"}
        </button>

        <button
          type="button"
          className="btn btn-sm btn-quiet"
          disabled={running || code === exercise.starterCode}
          onClick={() => setCode(exercise.starterCode)}
          title="Back to the code this exercise started from"
        >
          <ArrowClockwiseIcon size={14} />
          Reset
        </button>

        <span className="spacer" />

        {exercise.hints.length > 0 && hintsShown < exercise.hints.length && (
          <button
            type="button"
            className="btn btn-sm btn-quiet"
            onClick={() => setHintsShown((n) => n + 1)}
          >
            <LightbulbIcon size={14} />
            {hintsShown === 0
              ? `Hint (${exercise.hints.length})`
              : `Next hint (${exercise.hints.length - hintsShown} left)`}
          </button>
        )}

        <button
          type="button"
          className="btn btn-sm btn-quiet"
          onClick={() =>
            onAskTutor(
              `I'm stuck on the exercise for lesson ${lessonId}. Walk me through it without giving me the answer.`,
            )
          }
        >
          Ask the tutor
        </button>
      </div>

      <kbd className="nano faint exercise-kbd">Ctrl/Cmd + Enter to run</kbd>

      {hintsShown > 0 && (
        <ol className="hints">
          {exercise.hints.slice(0, hintsShown).map((hint) => (
            <li key={hint} className="small dim">
              {hint}
            </li>
          ))}
        </ol>
      )}

      {ranWithoutResult && (
        <p className="notice notice-warn" role="status">
          <WarningCircleIcon size={16} />
          <span>
            <strong>No test results came back.</strong> The tutor answered
            without running the grader — its reply says why.
          </span>
        </p>
      )}

      {result && (
        <Results result={result} onShowOutput={() => setShowOutput((v) => !v)} showOutput={showOutput} />
      )}

      {!result && !running && exercise.lastSubmission && (
        <p className="micro faint exercise-previous">
          Last attempt{" "}
          {exercise.lastSubmission.passed ? "passed" : "did not pass"} ·{" "}
          {new Date(exercise.lastSubmission.submittedAt).toLocaleString()}
          {exercise.lastSubmission.durationMs !== null &&
            ` · ${formatMs(exercise.lastSubmission.durationMs)}`}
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
  const failedCount = result.tests.filter((t) => !t.passed).length;

  return (
    <div
      className="results"
      data-outcome={result.outcome}
      role="status"
      aria-live="polite"
    >
      <div className="results-head">
        {result.passed ? (
          <CheckCircleIcon size={17} weight="fill" />
        ) : (
          <XCircleIcon size={17} weight="fill" />
        )}
        <strong className="small">{OUTCOME_COPY[result.outcome]}</strong>
        <span className="spacer" />
        <span className="nano faint mono">
          {result.tests.length > 0 && (
            <>
              {result.tests.length - failedCount}/{result.tests.length} ·{" "}
            </>
          )}
          {formatMs(result.durationMs)}
        </span>
      </div>

      {result.tests.length > 0 ? (
        <ul className="results-tests">
          {result.tests.map((test, i) => (
            <li key={`${test.name}-${i}`} data-passed={test.passed}>
              {test.passed ? (
                <CheckCircleIcon size={14} weight="fill" />
              ) : (
                <XCircleIcon size={14} weight="fill" />
              )}
              <span className="small">{test.name}</span>
              {test.message && <p className="micro mono results-message">{test.message}</p>}
            </li>
          ))}
        </ul>
      ) : (
        // `classify()` in the Boxlite adapter falls back to exit-code semantics
        // when the harness emits no AGENTTUTOR_RESULT line. That is a real
        // grade, just a coarse one, and pretending to a breakdown we do not
        // have would be worse than saying so.
        <p className="micro faint results-none">
          This exercise&rsquo;s harness reported a single pass/fail rather than
          per-test results.
        </p>
      )}

      {output ? (
        <>
          <button
            type="button"
            className="btn btn-sm btn-quiet results-toggle"
            aria-expanded={showOutput}
            onClick={onShowOutput}
          >
            {showOutput ? "Hide output" : "Show output"}
          </button>
          {showOutput && <pre className="results-output">{output}</pre>}
        </>
      ) : (
        // A crash with nothing to read is the harness image's doing, not a
        // dropped panel. The grader runs `npm run --silent test:harness`, and
        // `--silent` suppresses npm's own reason for failing along with its
        // noise — so a missing entrypoint fails completely mutely. Say that,
        // rather than leaving a blank space where an explanation should be.
        <p className="micro faint results-none">
          The harness produced no output.
        </p>
      )}
    </div>
  );
}

function formatMs(ms: number): string {
  return ms < 1_000 ? `${ms} ms` : `${(ms / 1_000).toFixed(1)} s`;
}
