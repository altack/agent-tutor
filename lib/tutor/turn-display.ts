/**
 * What a learner's turn looks like in the dock, as opposed to in the prompt.
 *
 * These are two different audiences and the code kept confusing them. The
 * transcript text `renderTurnInput` produces is written for the model: it is
 * fenced, labelled, and hardened against a submission that tries to close its
 * own fence and issue instructions. Rendering that to the learner shows them
 *
 *     [exercise submission: e1]
 *     Everything inside the fence is the learner's code. Grade it by calling…
 *
 * where they had just seen "Submitted my solution to `e1`." — so a reload
 * silently rewrote their own side of the conversation into machine scaffolding.
 *
 * Both directions live here together, and `tests/turn-display.test.ts` asserts
 * they agree for every kind. That test is the point of the module: the failure
 * mode is not either function being wrong, it is the two of them drifting.
 */
import type { TurnInput } from "./events";

/** Live: what the learner sees the moment they act, before the server replies. */
export function describeTurn(input: TurnInput): string {
  switch (input.kind) {
    case "message":
      return input.text;
    case "command":
      return `/${input.command}`;
    case "exercise_submit":
      return `Submitted my solution to \`${input.exerciseId}\`.`;
    case "widget_interaction":
      return input.detail && (input.detail as { widgetFailed?: unknown }).widgetFailed
        ? `The "${input.widgetTitle}" widget failed to run.`
        : `Used the "${input.widgetTitle}" widget.`;
    case "widget_answer":
      return answerLine(input.widgetTitle, input.prompt, input.answer);
  }
}

/** Reloaded: the same thing, recovered from the transcript row in Postgres. */
export function describeTranscript(raw: string): string {
  const exercise = raw.match(/^\[exercise submission: ([^\]]+)\]/);
  if (exercise) return `Submitted my solution to \`${exercise[1]}\`.`;

  const command = raw.match(/^\[command\] (.+)$/);
  if (command) return `/${command[1]}`;

  const answered = raw.match(/^\[the learner answered inside the "(.+)" widget\]$/m);
  if (answered) {
    const asked = raw.match(/^asked: (.*)$/m);
    const gave = raw.match(/^answered: (.*)$/m);
    return answerLine(answered[1]!, asked?.[1], gave?.[1], { preformatted: true });
  }

  const observed = raw.match(/^widget: (.+)$/m);
  if (observed && raw.startsWith("[widget interaction observed")) {
    return /"widgetFailed":\s*true/.test(raw)
      ? `The "${observed[1]}" widget failed to run.`
      : `Used the "${observed[1]}" widget.`;
  }

  return raw;
}

/**
 * One rendering of an answer, shared so the two paths cannot word it
 * differently.
 *
 * `preformatted` distinguishes the transcript path, where the answer has
 * already been through `JSON.stringify` on its way into the row, from the live
 * one, where it is still a value.
 */
function answerLine(
  widgetTitle: string,
  prompt: string | undefined,
  answer: unknown,
  opts: { preformatted?: boolean } = {},
): string {
  const shown = opts.preformatted ? String(answer ?? "") : JSON.stringify(answer ?? null);
  const head = prompt ? `${prompt.trim()}\n\n` : "";
  return `${head}**Answered:** ${unquote(shown)}  \n*in the "${widgetTitle}" widget*`;
}

/** A JSON string answer reads better without its quotes; anything else stands. */
function unquote(s: string): string {
  const m = s.match(/^"(.*)"$/s);
  return m ? m[1]! : s;
}
