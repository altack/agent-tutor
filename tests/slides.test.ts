import { describe, expect, it } from "vitest";
import { planSlides } from "@/components/player/lesson-prose";

const el = (tagName: string, textContent = "") => ({ tagName, textContent }) as unknown as Element;

describe("planSlides", () => {
  it("breaks at each h2 and keeps a substantial opening as its own slide", () => {
    const plan = planSlides([el("P", "hook"), el("PRE"), el("P"), el("H2", "Reading"), el("P"), el("H2", "Writing"), el("DIV")]);
    expect(plan.count).toBe(3);
    expect(plan.titles).toEqual(["Start", "Reading", "Writing"]);
    expect(plan.slideOf).toEqual([0, 0, 0, 1, 1, 2, 2]);
  });

  it("folds a short opening into the first section", () => {
    const plan = planSlides([el("P", "hook"), el("H2", "Your first signal"), el("PRE"), el("H2", "Derived"), el("P")]);
    expect(plan.count).toBe(2);
    expect(plan.titles).toEqual(["Your first signal", "Derived"]);
    expect(plan.slideOf).toEqual([0, 0, 0, 1, 1]);
  });

  it("is one slide when there are no headings", () => {
    expect(planSlides([el("P"), el("P")])).toEqual({ count: 1, titles: ["Start"], slideOf: [0, 0] });
  });
});
