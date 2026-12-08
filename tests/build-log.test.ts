import { describe, expect, it } from "vitest";
import { headlineFor, parseBuildLog } from "@/lib/course/build-log";

/**
 * The generation screen claims to show honest progress. That claim is only
 * true if the parser tracks what the builder actually wrote, so these lock the
 * shape of the log the builder emits today.
 */

const FULL = [
  "read 3 of 3 registered source(s)",
  "planning from 3 source(s)",
  'plan: "Row-Level Security" — 4 phase(s), 12 lesson(s)',
  "writing 12 lesson(s), 4 at a time",
  "  [1/12] What a policy enforces",
  "  [2/12] USING versus WITH CHECK",
  "publishing v1.0.0",
  "done in 167s",
].join("\n");

describe("parseBuildLog", () => {
  it("reads every field out of a finished build", () => {
    const p = parseBuildLog(FULL, "succeeded");
    expect(p.sourcesRead).toBe(3);
    expect(p.planName).toBe("Row-Level Security");
    expect(p.phases).toBe(4);
    expect(p.lessons).toBe(12);
    expect(p.version).toBe("1.0.0");
    expect(p.seconds).toBe(167);
    expect(p.failure).toBeNull();
    expect(p.written).toEqual(["What a policy enforces", "USING versus WITH CHECK"]);
  });

  it("marks every stage done once the job succeeded", () => {
    const p = parseBuildLog(FULL, "succeeded");
    expect(p.stages.every((s) => s.state === "done")).toBe(true);
  });

  it("accepts a hyphen where the builder writes an em dash", () => {
    const p = parseBuildLog('plan: "Indexing" - 2 phase(s), 5 lesson(s)', "running");
    expect(p.planName).toBe("Indexing");
    expect(p.phases).toBe(2);
    expect(p.lessons).toBe(5);
  });

  it("counts lessons written against the total the builder announced", () => {
    const partial = [
      "read 2 of 2 registered source(s)",
      "writing 12 lesson(s), 4 at a time",
      "  [1/12] One",
      "  [2/12] Two",
    ].join("\n");
    const write = parseBuildLog(partial, "running").stages.find((s) => s.id === "write");
    expect(write?.count).toEqual({ done: 2, total: 12 });
    expect(write?.state).toBe("active");
  });

  it("leaves later stages pending rather than inventing progress", () => {
    const p = parseBuildLog("read 1 of 1 registered source(s)", "running");
    const byId = Object.fromEntries(p.stages.map((s) => [s.id, s.state]));
    expect(byId.read).toBe("active");
    expect(byId.plan).toBe("pending");
    expect(byId.publish).toBe("pending");
  });

  it("surfaces the failure message and stops advancing", () => {
    const p = parseBuildLog(
      ["read 1 of 1 registered source(s)", "FAILED: planner returned no phases"].join("\n"),
      "failed",
    );
    expect(p.failure).toBe("planner returned no phases");
    expect(p.stages.some((s) => s.state === "active")).toBe(false);
    expect(p.stages.find((s) => s.id === "read")?.state).toBe("failed");
  });

  it("says a failed build failed even when the log is silent about it", () => {
    expect(parseBuildLog("", "failed").failure).toBe("The build failed.");
  });

  it("handles an empty queued job without throwing", () => {
    const p = parseBuildLog(null, "queued");
    expect(p.stages).toHaveLength(5);
    expect(p.written).toEqual([]);
    expect(p.stages[0]?.detail).toBe("Waiting for the builder");
  });

  it("ignores lines it does not recognise", () => {
    const p = parseBuildLog(["something unexpected", "read 4 of 5 registered source(s)"].join("\n"), "running");
    expect(p.sourcesRead).toBe(4);
  });
});

describe("headlineFor", () => {
  it("names the plan once the builder has one", () => {
    const p = parseBuildLog('plan: "Indexing" - 2 phase(s), 5 lesson(s)', "running");
    expect(headlineFor(p, "running")).toContain("Indexing");
  });

  it("does not claim success while a build is still running", () => {
    const p = parseBuildLog("read 1 of 1 registered source(s)", "running");
    expect(headlineFor(p, "running")).toBe("Reading what you brought");
  });

  it("reports a stopped build plainly", () => {
    expect(headlineFor(parseBuildLog("", "failed"), "failed")).toBe("The build stopped");
  });
});
