import { describe, expect, it } from "vitest";
import { placeWidget } from "@/lib/course/course-widgets";
import { normalizeWidgetBrief, tidyLesson } from "@/lib/course/builder";
import { checkpointQuestions } from "@/lib/course/checkpoint";
import { lessonTokens, placedWidgets } from "@/lib/markdown/lesson-markdown";

const LESSON = [
  "Hook.",
  "",
  "## Reading a signal",
  "",
  "Call it.",
  "",
  "## Writing one",
  "",
  "Use set.",
  "",
  ":::recap",
  "- Read a signal",
  ":::",
  "",
].join("\n");

describe("placeWidget", () => {
  it("ends the named section, before the next heading", () => {
    const out = placeWidget(LESSON, "Reading a signal", "l3-check");
    expect(out).toContain("Call it.\n\n:::widget l3-check\n:::\n\n## Writing one");
    expect(placedWidgets(out)).toEqual(["l3-check"]);
  });

  it("goes before the recap when the section is the last one", () => {
    const out = placeWidget(LESSON, "## Writing one", "l3-check");
    expect(out).toContain("Use set.\n\n:::widget l3-check\n:::\n\n:::recap");
  });

  it("falls back to before the recap when no heading matches", () => {
    const out = placeWidget(LESSON, "Something else", "l3-check");
    expect(out.indexOf(":::widget")).toBeLessThan(out.indexOf(":::recap"));
    expect(lessonTokens(out).map((t) => t.type).filter((t) => t === "directive")).toHaveLength(2);
  });
});

describe("tidyLesson", () => {
  it("unindents ::: lines and closes a block left open", () => {
    const out = tidyLesson("Intro.\n\n  :::cards\n  ### A\n  one\n");
    expect(out).toBe("Intro.\n\n:::cards\n  ### A\n  one\n:::\n");
  });

  it("leaves ::: inside a code fence alone", () => {
    const src = "```md\n  :::tabs\n```\n";
    expect(tidyLesson(src)).toBe(src);
  });
});

describe("normalizeWidgetBrief", () => {
  it("keeps a brief with an idea and drops anything else", () => {
    expect(normalizeWidgetBrief({ idea: " predict it " })).toEqual({ idea: "predict it" });
    expect(normalizeWidgetBrief({ idea: "" })).toBeUndefined();
    expect(normalizeWidgetBrief("predict")).toBeUndefined();
  });
});

describe("checkpointQuestions", () => {
  const q = (over: Record<string, unknown>) => ({
    id: "q",
    type: "multiple-choice",
    question: "Which?",
    options: ["a", "b", "c"],
    correct: 1,
    explanation: "Because.",
    ...over,
  });

  it("keeps sound multiple-choice questions only", () => {
    const quiz = {
      questions: [
        q({ id: "ok" }),
        q({ id: "range", correct: 3 }),
        q({ id: "few", options: ["a"] }),
        q({ id: "why", explanation: " " }),
        q({ id: "free", type: "free-response" }),
        q({ id: "str", correct: "1" }),
      ],
    } as never;
    expect(checkpointQuestions(quiz).map((x) => x.id)).toEqual(["ok"]);
  });
});
