import { describe, expect, it } from "vitest";
import { normalizePlanLists } from "@/lib/course/builder";

/**
 * The planner's output is model-supplied, and a forced tool call guarantees the
 * tool was called — not that the arguments match their declared types. This is
 * the boundary where that stops being true quietly.
 */
describe("normalizePlanLists", () => {
  it("passes a real array through, dropping blanks and non-strings", () => {
    expect(normalizePlanLists(["angular", "", "signals", 7, null])).toEqual([
      "angular",
      "signals",
    ]);
  });

  it("splits the comma-separated string the planner actually returned", () => {
    // Verbatim from a real build: declared as an array of strings, delivered as
    // one string, written into a jsonb column typed string[], and only noticed
    // three layers later when Studio called .join(" ") on it.
    expect(
      normalizePlanLists(
        "angular, signals, reactivity, state-management, rxjs-migration, typescript",
      ),
    ).toEqual([
      "angular",
      "signals",
      "reactivity",
      "state-management",
      "rxjs-migration",
      "typescript",
    ]);
  });

  it("also splits on semicolons and newlines", () => {
    expect(normalizePlanLists("a; b\nc")).toEqual(["a", "b", "c"]);
  });

  it("returns an empty list for anything else, rather than throwing downstream", () => {
    expect(normalizePlanLists(undefined)).toEqual([]);
    expect(normalizePlanLists(null)).toEqual([]);
    expect(normalizePlanLists(42)).toEqual([]);
    expect(normalizePlanLists({ tags: "angular" })).toEqual([]);
    expect(normalizePlanLists("   ")).toEqual([]);
  });
});
