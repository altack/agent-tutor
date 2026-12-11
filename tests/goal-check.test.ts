import { describe, expect, it } from "vitest";
import { cleanTitle, GOAL_CHECK_SCHEMA, readGoalCheck, TITLE_MAX } from "@/lib/course/goal-check";

const answer = (o: Record<string, unknown>) =>
  JSON.stringify({ usable: true, problem: "none", title: "A Title", level: "unsaid", pace: "unsaid", ...o });

describe("goal check", () => {
  it("asks for every field and nothing else", () => {
    expect(GOAL_CHECK_SCHEMA.required).toEqual(["usable", "problem", "title", "level", "pace"]);
    expect(GOAL_CHECK_SCHEMA.additionalProperties).toBe(false);
  });

  it("reads a usable goal with its title, and level and pace only when said", () => {
    expect(readGoalCheck(answer({ title: "Postgres Row-Level Security" }))).toEqual({
      usable: true,
      problem: null,
      title: "Postgres Row-Level Security",
      level: null,
      pace: null,
    });
    expect(readGoalCheck(answer({ level: "some", pace: "weekend" }))).toMatchObject({ level: "some", pace: "weekend" });
  });

  it("gives a reason whenever the goal is not usable, and suggests nothing", () => {
    expect(readGoalCheck(answer({ usable: false, problem: "gibberish", title: "x", level: "new" }))).toEqual({
      usable: false,
      problem: "gibberish",
      title: null,
      level: null,
      pace: null,
    });
    // Fields that disagree: not usable wins, with a reason.
    expect(readGoalCheck(answer({ usable: false, problem: "none" }))).toMatchObject({ usable: false, problem: "no_subject" });
    expect(readGoalCheck(answer({ usable: true, problem: "not_learning" }))).toMatchObject({ usable: false, problem: "not_learning" });
  });

  it("refuses anything outside the schema", () => {
    expect(readGoalCheck("not json")).toBeNull();
    expect(readGoalCheck(answer({ level: "expert" }))).toBeNull();
    expect(readGoalCheck(JSON.stringify({ usable: true }))).toBeNull();
  });
});

describe("title from the model's answer", () => {
  it("strips the wrapping a model sometimes adds", () => {
    expect(cleanTitle('"Conversational Italian for a Trip".')).toBe("Conversational Italian for a Trip");
    expect(cleanTitle("Title: Reading a Balance Sheet")).toBe("Reading a Balance Sheet");
    expect(cleanTitle("**Angular Signal Stores, Step by Step**")).toBe("Angular Signal Stores, Step by Step");
    expect(cleanTitle("  \n ")).toBe("");
  });

  it("cuts a long one at a word", () => {
    const long = "A very long course title that keeps going well past what any catalogue would ever show on a card";
    const got = cleanTitle(long);
    expect(got.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(long.startsWith(got)).toBe(true);
  });
});
