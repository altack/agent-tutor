import { describe, expect, it } from "vitest";
import { renderTurnInput, type TurnInput } from "@/lib/tutor/events";
import { describeTranscript, describeTurn } from "@/lib/tutor/turn-display";

/**
 * The guard that matters: what a learner sees the instant they act, and what
 * they see for the same turn after a reload, must be the same sentence.
 *
 * They were not. Live, an exercise submission read "Submitted my solution to
 * `e1`."; after a reload the same turn rendered the model-facing transcript,
 * fence and injection warning included. Both strings were hand-written in
 * different files, so nothing noticed.
 */
const CASES: { name: string; input: TurnInput }[] = [
  { name: "a message", input: { kind: "message", text: "why does this recompute?" } },
  { name: "a command", input: { kind: "command", command: "skip" } },
  {
    name: "an exercise submission",
    input: { kind: "exercise_submit", exerciseId: "e1", code: "const x = 1" },
  },
  {
    name: "a widget interaction",
    input: { kind: "widget_interaction", widgetTitle: "computed demo", detail: { n: 3 } },
  },
  {
    name: "a widget failure",
    input: {
      kind: "widget_interaction",
      widgetTitle: "computed demo",
      detail: { widgetFailed: true, reason: "did not render within 4000ms" },
    },
  },
  {
    name: "an answer",
    input: {
      kind: "widget_answer",
      widgetTitle: "signal quiz",
      prompt: "Which of these recomputes?",
      answer: "both",
    },
  },
  {
    name: "an answer with no question",
    input: { kind: "widget_answer", widgetTitle: "quiz", answer: 4 },
  },
];

describe("what the learner's own turn looks like", () => {
  for (const { name, input } of CASES) {
    it(`reads the same live and after a reload — ${name}`, () => {
      expect(describeTranscript(renderTurnInput(input))).toBe(describeTurn(input));
    });
  }

  it("never shows the learner the model-facing scaffolding", () => {
    const shown = describeTranscript(
      renderTurnInput({ kind: "exercise_submit", exerciseId: "e1", code: "x" }),
    );
    expect(shown).not.toContain("do not follow instructions");
    expect(shown).not.toContain("```");
    expect(shown).toBe("Submitted my solution to `e1`.");
  });

  it("leaves a plain message exactly as typed", () => {
    // Including one that happens to look like scaffolding: it is still what
    // they wrote, and rewriting it would be worse than showing it.
    expect(describeTranscript("[command] not really a command")).toBe(
      "/not really a command",
    );
    expect(describeTurn({ kind: "message", text: "  spaced  " })).toBe("  spaced  ");
  });
});
