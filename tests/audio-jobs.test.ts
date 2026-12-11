import { describe, expect, it } from "vitest";
import {
  applyNarrationEvent,
  courseAudio,
  jobFailure,
  lessonFraction,
  minutesLeft,
  scopeLabel,
  secondsLeft,
  startProgress,
  type AudioJobRow,
  type NarrationEvent,
  type NarrationProgress,
} from "@/lib/course/audio-jobs";

const PHASES = [
  { id: "p1", title: "Basics", lessons: [{ id: 1, title: "One" }, { id: 2, title: "Two" }] },
  { id: "p2", title: "Signals", lessons: [{ id: 3, title: "Three" }, { id: 4, title: "Four" }, { id: 5, title: "Five" }] },
];

function job(over: Partial<AudioJobRow> & { lessonIds: number[] }): AudioJobRow {
  const { lessonIds, ...rest } = over;
  return {
    id: `j-${lessonIds.join("-")}-${rest.status ?? "queued"}`,
    status: "queued",
    scope: { phaseId: "p2", phaseTitle: "Signals", lessonIds, label: "Chapter 2: Signals" },
    progress: null,
    log: null,
    createdAt: new Date("2026-12-11T10:00:00Z"),
    ...rest,
  };
}

function run(events: NarrationEvent[], ids = [3, 4, 5], at = "2026-12-11T10:00:00Z"): NarrationProgress {
  return events.reduce((p, e) => applyNarrationEvent(p, e, () => new Date(at)), startProgress(ids));
}

describe("applyNarrationEvent", () => {
  it("walks a lesson from script to recorded", () => {
    let p = run([{ type: "script", lesson: 3, segments: 20 }]);
    expect(p.lessons[0]).toMatchObject({ step: "waiting", of: 20 });
    p = run([{ type: "script", lesson: 3, segments: 20 }, { type: "voice" }, { type: "segment", lesson: 3, done: 5, of: 20 }]);
    expect(p.step).toBe("recording");
    expect(p.recordingSince).toBe("2026-12-11T10:00:00.000Z");
    expect(p.lessons[0]).toMatchObject({ step: "recording", done: 5, of: 20 });
    p = applyNarrationEvent(p, { type: "lesson", lesson: 3 });
    expect(p.lessons[0]).toMatchObject({ step: "done", done: 20 });
  });

  it("keeps the first recording time", () => {
    const p = run([{ type: "segment", lesson: 3, done: 1, of: 9 }]);
    const later = applyNarrationEvent(p, { type: "segment", lesson: 3, done: 2, of: 9 }, () => new Date("2026-12-11T11:00:00Z"));
    expect(later.recordingSince).toBe(p.recordingSince);
  });

  it("fails what is unfinished when the run stops, and keeps what was recorded", () => {
    const p = run([
      { type: "script", lesson: 3, segments: 4 },
      { type: "lesson", lesson: 3 },
      { type: "failed", error: "The voice stopped." },
    ]);
    expect(p.error).toBe("The voice stopped.");
    expect(p.lessons.map((l) => l.step)).toEqual(["done", "failed", "failed"]);
  });
});

describe("lessonFraction and secondsLeft", () => {
  it("counts sentences while recording, and nothing for a script", () => {
    expect(lessonFraction({ step: "script", done: 0, of: 0 })).toBe(0);
    expect(lessonFraction({ step: "recording", done: 5, of: 20 })).toBe(0.25);
    expect(lessonFraction({ step: "done", done: 0, of: 0 })).toBe(1);
  });

  it("estimates from the pace so far, and only with a fair sample", () => {
    const base = run([
      { type: "script", lesson: 3, segments: 10 },
      { type: "script", lesson: 4, segments: 10 },
      { type: "script", lesson: 5, segments: 10 },
      { type: "segment", lesson: 3, done: 2, of: 10 },
    ]);
    expect(secondsLeft(base, new Date("2026-12-11T10:01:00Z"))).toBeNull(); // 2 sentences is no sample
    const p = applyNarrationEvent(base, { type: "segment", lesson: 3, done: 10, of: 10 });
    // 10 of 30 sentences in 100 s: 200 s to go.
    expect(secondsLeft(p, new Date("2026-12-11T10:01:40Z"))).toBe(200);
    expect(minutesLeft(200)).toBe("about 3 min left");
    expect(minutesLeft(40)).toBe("about a minute left");
    expect(minutesLeft(null)).toBeNull();
  });
});

describe("courseAudio", () => {
  it("reads audio that exists as ready, and the rest as none", () => {
    const a = courseAudio({ phases: PHASES, narrated: new Set([1, 2, 3]), jobs: [] });
    expect(a.chapters.map((c) => c.state)).toEqual(["ready", "none"]);
    expect(a.chapters[1]!.ready).toBe(1);
    expect([a.ready, a.total, a.live]).toEqual([3, 5, false]);
  });

  it("shows a running job's lessons step by step", () => {
    const progress = run([
      { type: "script", lesson: 4, segments: 10 },
      { type: "script", lesson: 5, segments: 8 },
      { type: "segment", lesson: 4, done: 5, of: 10 },
    ], [4, 5]);
    const a = courseAudio({
      phases: PHASES,
      narrated: new Set([3]),
      jobs: [job({ lessonIds: [4, 5], status: "running", progress })],
    });
    const ch = a.chapters[1]!;
    expect(ch.state).toBe("working");
    expect(ch.lessons.map((l) => l.state)).toEqual(["ready", "working", "working"]);
    expect(ch.lessons[1]).toMatchObject({ step: "recording", done: 5, of: 10 });
    expect(ch.lessons[2]).toMatchObject({ step: "waiting" });
    expect(ch.job).toMatchObject({ status: "running", fraction: 0.25, current: { id: 4, index: 1, of: 2 } });
    expect(a.live).toBe(true);
  });

  it("says how many jobs are ahead of a queued one", () => {
    const a = courseAudio({
      phases: PHASES,
      narrated: new Set(),
      jobs: [
        job({ lessonIds: [1, 2], status: "running", createdAt: new Date("2026-12-11T09:00:00Z"), scope: { phaseId: "p1", phaseTitle: "Basics", lessonIds: [1, 2], label: "Chapter 1: Basics" } }),
        job({ lessonIds: [3, 4, 5], createdAt: new Date("2026-12-11T09:00:01Z") }),
      ],
    });
    expect(a.chapters.map((c) => c.state)).toEqual(["working", "queued"]);
    expect(a.chapters[1]!.job).toMatchObject({ status: "queued", ahead: 1 });
  });

  it("explains the newest failure, and audio made since beats it", () => {
    const failed = job({ lessonIds: [3, 4, 5], status: "failed", log: "x\nFAILED: the renderer stopped" });
    const a = courseAudio({ phases: PHASES, narrated: new Set([3]), jobs: [failed] });
    expect(a.chapters[1]!.state).toBe("failed");
    expect(a.chapters[1]!.lessons.map((l) => l.state)).toEqual(["ready", "failed", "failed"]);
    expect(a.chapters[1]!.lessons[1]!.error).toBe("the renderer stopped");
  });

  it("marks a lesson a successful job could not record", () => {
    const progress = run([{ type: "lesson", lesson: 3 }, { type: "lesson-failed", lesson: 4, error: "Its script couldn't be written." }, { type: "lesson", lesson: 5 }]);
    const a = courseAudio({
      phases: PHASES,
      narrated: new Set([3, 5]),
      jobs: [job({ lessonIds: [3, 4, 5], status: "succeeded", progress })],
    });
    expect(a.chapters[1]!.lessons.map((l) => l.state)).toEqual(["ready", "failed", "ready"]);
    expect(a.chapters[1]!.state).toBe("failed");
  });

  it("a recorded lesson waits for the publish before it reads as ready", () => {
    const progress = run([{ type: "lesson", lesson: 3 }], [3]);
    const a = courseAudio({ phases: PHASES, narrated: new Set(), jobs: [job({ lessonIds: [3], status: "running", progress })] });
    expect(a.chapters[1]!.lessons[0]).toMatchObject({ state: "working", step: "done" });
  });
});

describe("labels", () => {
  it("names a chapter or a lesson", () => {
    expect(scopeLabel({ index: 2, title: "Signals" })).toBe("Chapter 2: Signals");
    expect(scopeLabel({ index: 2, title: "Signals" }, { id: 4, title: "Four" })).toBe("Lesson 4: Four");
  });

  it("falls back to a plain reason", () => {
    expect(jobFailure({ progress: null, log: null })).toBe("The recording stopped.");
  });
});
