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
    expect(p.stages).toHaveLength(7);
    expect(p.written).toEqual([]);
    expect(p.stages[0]?.detail).toBe("Waiting for the builder");
  });

  it("counts lessons reviewed once writing is over", () => {
    const log = [
      "writing 3 lesson(s), 4 at a time",
      "  [1/3] One",
      "  [2/3] Two",
      "  [3/3] Three",
      "review: 3 lesson(s), 3 at a time, up to 2 exchange(s) each",
      "  review lesson 2: 2 finding(s); 2 fixed, 0 upheld, 0 unresolved; revised",
    ].join("\n");
    const p = parseBuildLog(log, "running");
    const byId = Object.fromEntries(p.stages.map((s) => [s.id, s]));
    expect(byId.write?.state).toBe("done");
    expect(byId.review?.state).toBe("active");
    expect(byId.review?.count).toEqual({ done: 1, total: 3 });
    expect(headlineFor(p, "running")).toBe("Reviewing the lessons");
  });

  it("moves on to the finishing passes when the review reports its verdict", () => {
    const log = [
      "writing 2 lesson(s), 4 at a time",
      "  [1/2] One",
      "  [2/2] Two",
      "review: 2 lesson(s), 3 at a time, up to 2 exchange(s) each",
      "  review lesson 1: 1 finding(s); 1 fixed, 0 upheld, 0 unresolved; revised",
      "  review lesson 2: could not be reviewed (see the review record)",
      "review: needs attention; 5 finding(s), 4 fixed, 0 upheld, 1 unresolved, 1 unreviewed",
    ].join("\n");
    const p = parseBuildLog(log, "running");
    const byId = Object.fromEntries(p.stages.map((s) => [s.id, s]));
    expect(byId.review?.state).toBe("done");
    expect(byId.review?.detail).toBe("4 of 5 findings settled, 1 unresolved");
    expect(byId.finish?.state).toBe("active");
    expect(headlineFor(p, "running")).toBe("Adding checks and figures");
  });

  it("shows a finished build's review as it stands now, not as the log left it", () => {
    const log = [
      "review: 2 lesson(s), 3 at a time, up to 2 exchange(s) each",
      "review: needs attention; 74 finding(s), 70 fixed, 2 upheld, 2 unresolved, 0 unreviewed",
      "publishing v1.0.0",
      "done in 900s",
    ].join("\n");
    const detail = (p: ReturnType<typeof parseBuildLog>) => p.stages.find((s) => s.id === "review")?.detail;
    expect(detail(parseBuildLog(log, "succeeded"))).toBe("72 of 74 findings settled, 2 unresolved");
    expect(detail(parseBuildLog(log, "succeeded", { review: { findings: 75, settled: 75, unresolved: 0 } }))).toBe(
      "75 findings, all settled",
    );
  });

  it("leaves out a review the builder skipped", () => {
    const log = ["writing 1 lesson(s), 4 at a time", "  [1/1] One", "widgets: 1 placed", "publishing v1.0.0"].join("\n");
    const ids = parseBuildLog(log, "running").stages.map((s) => s.id);
    expect(ids).not.toContain("review");
    expect(ids).toContain("finish");
  });

  it("does not take pictures read before planning for the finishing passes", () => {
    const log = ["pictures: 3 in the sources, reading off (BUILDER_IMAGES=0)", "read 2 of 2 registered source(s)"].join("\n");
    expect(parseBuildLog(log, "running").stages.find((s) => s.state === "active")?.id).toBe("read");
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
    expect(headlineFor(p, "running")).toBe("Reading your sources");
  });

  it("reports a stopped build plainly", () => {
    expect(headlineFor(parseBuildLog("", "failed"), "failed")).toBe("The build stopped");
  });
});
