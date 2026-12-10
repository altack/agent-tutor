import { describe, expect, it } from "vitest";
import { sharedAnswersMessage } from "@/lib/course/shared-answers";

describe("sharedAnswersMessage", () => {
  it("lists what was asked, what the learner picked and whether it was right", () => {
    const msg = sharedAnswersMessage("Predict the value", [
      { prompt: "What does remaining() return?", answer: "1", correct: false },
      { prompt: "After toggling Shop, what is remaining()?", answer: "1", correct: true },
    ]);
    expect(msg).toBe(
      [
        `My answers from the lesson's check "Predict the value". Can we go over them?`,
        "",
        "1. What does remaining() return? I picked **1**, which was not right.",
        "2. After toggling Shop, what is remaining()? I picked **1**, which was right.",
      ].join("\n"),
    );
  });

  it("adds the score when the check reported one", () => {
    const msg = sharedAnswersMessage("Sort them", [{ question: "Q", picked: ["a", "b"] }], { score: 3, total: 4 });
    expect(msg).toContain("1. Q I picked **a, b**.");
    expect(msg.endsWith("I got 3 of 4.")).toBe(true);
  });

  it("keeps an answer of an unknown shape, flattened and clipped", () => {
    const msg = sharedAnswersMessage("X", ["line one\nline two", { weird: { nested: true } }, "y".repeat(500)]);
    const lines = msg.split("\n");
    expect(lines[2]).toBe("1. line one line two");
    expect(lines[3]).toBe('2. {"weird":{"nested":true}}');
    expect(lines[4]!.length).toBeLessThan(310);
  });

  it("caps a long list", () => {
    const msg = sharedAnswersMessage("X", Array.from({ length: 25 }, (_, i) => ({ prompt: `q${i}`, answer: "a" })));
    expect(msg).toContain("20. q19");
    expect(msg).not.toContain("21. ");
    expect(msg).toContain("…and 5 more.");
  });
});
