import { describe, expect, it } from "vitest";
import { coverSpec, PALETTES } from "@/lib/brand/cover";
import { duration, initials, percent, plural, price, relativeTime } from "@/lib/format";

/**
 * Cover artwork is rendered on the server and hydrated on the client, so a spec
 * that is not a pure function of its seed shows up as a hydration mismatch on
 * every course card at once.
 */
describe("coverSpec", () => {
  it("is stable for the same seed", () => {
    const a = coverSpec("row-level-security", "postgres security");
    const b = coverSpec("row-level-security", "postgres security");
    expect(a).toEqual(b);
  });

  it("separates different courses", () => {
    const seeds = ["a-course", "another-course", "third-course", "fourth"];
    const specs = seeds.map((s) => coverSpec(s));
    const shapes = new Set(specs.map((s) => `${s.palette.id}:${s.motif}:${s.rotation}`));
    expect(shapes.size).toBeGreaterThan(1);
  });

  it("routes a subject to its affinity palette", () => {
    const cooking = coverSpec("pasta-course", "cooking pasta from scratch");
    expect(["clay", "oxide", "sand"]).toContain(cooking.palette.id);

    const code = coverSpec("ts-course", "typescript software engineering");
    expect(["cobalt", "lagoon", "graphite"]).toContain(code.palette.id);
  });

  it("still returns a usable spec for an empty seed", () => {
    const spec = coverSpec("");
    expect(PALETTES.map((p) => p.id)).toContain(spec.palette.id);
    expect(spec.rotation).toBeGreaterThanOrEqual(0);
    expect(spec.rotation).toBeLessThan(360);
    expect(spec.density).toBeGreaterThan(0);
  });
});

describe("format helpers", () => {
  it("formats durations without lying about zero", () => {
    expect(duration(0)).toBe("-");
    expect(duration(45)).toBe("45m");
    expect(duration(60)).toBe("1h");
    expect(duration(95)).toBe("1h 35m");
  });

  it("never shows 100 percent before the last lesson is done", () => {
    // 99.75 would round up to a finished-looking 100 with one lesson left.
    expect(percent(399, 400)).toBe(99);
    expect(percent(35, 35)).toBe(100);
    expect(percent(34, 35)).toBe(97);
    expect(percent(0, 35)).toBe(0);
    // And nothing under way ever rounds down to a not-started-looking 0.
    expect(percent(1, 400)).toBe(1);
    expect(percent(5, 0)).toBe(0);
  });

  it("pluralises", () => {
    expect(plural(1, "lesson")).toBe("1 lesson");
    expect(plural(2, "lesson")).toBe("2 lessons");
    expect(plural(3, "phase")).toBe("3 phases");
  });

  it("prices free courses as free", () => {
    expect(price(0)).toBe("Free");
    expect(price(2500)).toBe("$25");
    expect(price(2550)).toBe("$25.50");
  });

  it("derives initials from a name or an email", () => {
    expect(initials("Ada Lovelace")).toBe("AL");
    expect(initials("learner@agenttutor.local")).toBe("le");
    expect(initials("")).toBe("?");
  });

  it("formats relative time against an injected clock", () => {
    const now = Date.parse("2026-08-24T12:00:00Z");
    expect(relativeTime("2026-08-24T11:59:50Z", now)).toBe("just now");
    expect(relativeTime("2026-08-24T09:00:00Z", now)).toBe("3 hours ago");
    expect(relativeTime("not a date", now)).toBe("");
  });
});
