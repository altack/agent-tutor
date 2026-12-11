import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  contains,
  readPage,
  reviewCourse,
  reviewLesson,
  type LessonContext,
  type WebLookup,
  type OpenFinding,
  type RawFinding,
  type ReviewModels,
} from "@/lib/course/course-review";
import { canonical, clean, GENESIS, ReviewLog, verifyChain, type ChainedEvent } from "@/lib/course/review-log";
import type { Lesson } from "@/lib/course/types";

/**
 * The adversarial review without a model: scripted reviewer and author, an
 * in-memory store. What is pinned here is what the host decides on its own,
 * because those are the rules that make the record worth auditing.
 */

function memoryLog(): { log: ReviewLog; events: ChainedEvent[] } {
  const events: ChainedEvent[] = [];
  let t = Date.UTC(2026, 11, 8, 12, 0, 0);
  const log = new ReviewLog("review-1", { insert: async (e) => void events.push(e) }, () => new Date(t++));
  return { log, events };
}

const SOURCE = {
  uri: "docs/signals.md",
  title: "Signals",
  text: "A computed signal is lazily evaluated and memoized. It recomputes only when a signal it read has changed.",
};

const lesson = (): Lesson => ({
  id: 1,
  title: "Computed",
  estimatedMinutes: 10,
  objectives: ["Explain when computed recomputes"],
  content: "# Computed\n\nA computed signal recomputes on every read, so keep it cheap.\n\nIt is memoized between changes of what it read.",
  sources: [SOURCE.uri],
});

const ctx = (l = lesson()): LessonContext => ({
  courseName: "Signals",
  audience: "Angular developers",
  lesson: l,
  sources: [SOURCE],
  instructions: null,
});

const WRONG = "A computed signal recomputes on every read";
const finding = (over: Partial<RawFinding> = {}): RawFinding => ({
  severity: "blocking",
  category: "inaccurate",
  quote: WRONG,
  problem: "The source says it recomputes only when a dependency changed.",
  evidence: [{ source: SOURCE.uri, quote: "It recomputes only when a signal it read has changed." }],
  suggestion: "Say it recomputes only when a signal it read changes.",
  ...over,
});

function script(parts: Partial<ReviewModels>): ReviewModels {
  return {
    review: parts.review ?? (async () => []),
    answer: parts.answer ?? (async () => ({ responses: [] })),
    rule: parts.rule ?? (async () => ({ rulings: [], newFindings: [] })),
  };
}

const kinds = (events: ChainedEvent[]) => events.map((e) => `${e.actor}:${e.kind}`);
const limits = (exchanges: number) => ({
  exchanges,
  concurrency: 2,
  sourceChars: 60_000,
  minEvidenceChars: 15,
  minQuoteChars: 8,
  minRevisionRatio: 0.4,
});

describe("the audit chain", () => {
  it("links every event to the one before, also when appends race", async () => {
    const { log, events } = memoryLog();
    await Promise.all(Array.from({ length: 20 }, (_, i) => log.append({ actor: "host", kind: "note", payload: { i } })));
    expect(events.map((e) => e.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(events[0]!.prevHash).toBe(GENESIS);
    expect(verifyChain(events, log.head)).toEqual({ ok: true, count: 20 });
  });

  it("survives the database's round trip, which does not keep key order", async () => {
    const { log, events } = memoryLog();
    await log.append({ actor: "reviewer", kind: "finding", lessonId: 1, findingId: "L1-F1", payload: { b: 1, a: { d: [1, "x"], c: null } } });
    const shuffled = events.map((e) => ({ ...e, payload: JSON.parse(JSON.stringify({ a: { c: null, d: [1, "x"] }, b: 1 })) }));
    expect(verifyChain(shuffled, log.head).ok).toBe(true);
    expect(canonical({ b: 1, a: 2 })).toBe(canonical({ a: 2, b: 1 }));
  });

  it("says where it was changed, cut or reordered", async () => {
    const { log, events } = memoryLog();
    for (let i = 0; i < 5; i++) await log.append({ actor: "host", kind: "note", payload: { i } });

    const edited = events.map((e) => (e.seq === 3 ? { ...e, payload: { i: 99 } } : e));
    expect(verifyChain(edited, log.head)).toMatchObject({ ok: false, seq: 3, reason: expect.stringMatching(/changed/) });

    const gap = events.filter((e) => e.seq !== 2);
    expect(verifyChain(gap, log.head)).toMatchObject({ ok: false, seq: 3 });

    const cut = events.slice(0, 4);
    expect(verifyChain(cut).ok).toBe(true);
    expect(verifyChain(cut, log.head)).toMatchObject({ ok: false, reason: expect.stringMatching(/removed from the end/) });

    const swapped = events.map((e) => (e.seq === 4 ? { ...e, seq: 5 } : e.seq === 5 ? { ...e, seq: 4 } : e));
    expect(verifyChain(swapped, log.head).ok).toBe(false);
  });

  it("stores what jsonb accepts: no NUL, no lone surrogate", () => {
    expect(clean({ s: "a\u0000b\uD800c" })).toEqual({ s: "ab�c" });
  });

  it("stops after a failed write rather than leave a gap", async () => {
    let fail = true;
    const log = new ReviewLog("r", { insert: async () => { if (fail) throw new Error("db down"); } });
    await expect(log.append({ actor: "host", kind: "a", payload: {} })).rejects.toThrow(/db down/);
    fail = false;
    await expect(log.append({ actor: "host", kind: "b", payload: {} })).rejects.toThrow(/stopped/);
  });
});

describe("quotes", () => {
  it("match through whitespace, emphasis and typographic quotes, not through paraphrase", () => {
    expect(contains("Use `computed()` for **derived**\n state.", "Use computed() for derived state.", 8)).toBe(true);
    expect(contains("It's “memoized”.", `It's "memoized".`, 8)).toBe(true);
    expect(contains("Use computed() for derived state.", "Use computed() for all state.", 8)).toBe(false);
    expect(contains("abc", "abc", 8)).toBe(false);
  });
});

describe("a lesson's review", () => {
  it("passes a sound lesson in one round", async () => {
    const { log, events } = memoryLog();
    const r = await reviewLesson(ctx(), script({}), log, limits(2));
    expect(r).toMatchObject({ reviewed: true, revised: false, rounds: 1, findings: [] });
    expect(kinds(events)).toEqual(["host:lesson-opened", "host:lesson-closed"]);
  });

  it("discards a finding whose quote is not in the lesson", async () => {
    const { log, events } = memoryLog();
    const r = await reviewLesson(ctx(), script({ review: async () => [finding({ quote: "computed signals are eager" })] }), log, limits(2));
    expect(r.findings).toEqual([]);
    expect(events.find((e) => e.kind === "finding-discarded")?.payload).toMatchObject({ reasons: ["its quote is not in the lesson"] });
  });

  it("closes a finding the author fixed and the reviewer accepted, and publishes the fix", async () => {
    const { log, events } = memoryLog();
    const c = ctx();
    const models = script({
      review: async () => [finding()],
      answer: async (_ctx, open) => ({
        // A fix quotes the text it replaced: found, in the lesson as it was.
        responses: [{ findingId: open[0]!.id, action: "fix", note: "Corrected.", evidence: [{ source: "lesson", quote: WRONG }] }],
        revisedLesson: { content: c.lesson.content.replace("recomputes on every read, so keep it cheap", "recomputes only when a signal it read changes") },
      }),
      rule: async (_ctx, _before, open) => ({ rulings: [{ findingId: open[0]!.id, verdict: "settled", reason: "Now matches the source." }], newFindings: [] }),
    });
    const r = await reviewLesson(c, models, log, limits(2));
    expect(events.find((e) => e.kind === "response")?.payload.evidence).toEqual([{ source: "lesson", quote: WRONG, verified: true }]);
    expect(r.findings.map((f) => f.state)).toEqual(["fixed"]);
    expect(r.revised).toBe(true);
    expect(c.lesson.content).toContain("recomputes only when a signal it read changes");
    const revision = events.find((e) => e.kind === "revision")!;
    expect(revision.payload.before).toContain(WRONG);
    expect(revision.payload.after).not.toContain(WRONG);
    expect(kinds(events)).toEqual([
      "host:lesson-opened",
      "reviewer:finding",
      "author:response",
      "author:revision",
      "reviewer:ruling",
      "host:finding-closed",
      "host:lesson-closed",
    ]);
  });

  it("keeps the text when the author proves the finding wrong", async () => {
    const { log } = memoryLog();
    const c = ctx();
    const original = c.lesson.content;
    const models = script({
      review: async () => [finding({ quote: "It is memoized between changes", category: "unsupported", evidence: [] })],
      answer: async (_ctx, open) => ({
        responses: [
          {
            findingId: open[0]!.id,
            action: "challenge",
            note: "The source says exactly this.",
            evidence: [{ source: SOURCE.uri, quote: "A computed signal is lazily evaluated and memoized." }],
          },
        ],
      }),
      rule: async (_ctx, _before, open) => ({ rulings: [{ findingId: open[0]!.id, verdict: "settled", reason: "Proven." }], newFindings: [] }),
    });
    const r = await reviewLesson(c, models, log, limits(2));
    expect(r.findings.map((f) => f.state)).toEqual(["upheld"]);
    expect(c.lesson.content).toBe(original);
  });

  it("will not uphold a challenge with no quote the host could find, whatever the reviewer says", async () => {
    const { log, events } = memoryLog();
    const models = script({
      review: async () => [finding()],
      answer: async (_ctx, open) => ({
        responses: [
          { findingId: open[0]!.id, action: "challenge", note: "Trust me.", evidence: [{ source: SOURCE.uri, quote: "computed recomputes on every single read always" }] },
        ],
      }),
      rule: async (_ctx, _before, open) => ({ rulings: [{ findingId: open[0]!.id, verdict: "settled", reason: "Fine." }], newFindings: [] }),
    });
    const r = await reviewLesson(ctx(), models, log, limits(1));
    expect(r.findings.map((f) => f.state)).toEqual(["unresolved"]);
    expect(events.find((e) => e.kind === "response")?.payload.evidence).toEqual([
      { source: SOURCE.uri, quote: "computed recomputes on every single read always", verified: false },
    ]);
    expect(events.find((e) => e.kind === "ruling-overridden")?.payload.reason).toMatch(/without at least one quote/);
  });

  it("will not close a fix the lesson does not show", async () => {
    const { log, events } = memoryLog();
    const models = script({
      review: async () => [finding()],
      answer: async (_ctx, open) => ({ responses: [{ findingId: open[0]!.id, action: "fix", note: "Done.", evidence: [] }] }),
      rule: async (_ctx, _before, open) => ({ rulings: [{ findingId: open[0]!.id, verdict: "settled", reason: "Ok." }], newFindings: [] }),
    });
    const r = await reviewLesson(ctx(), models, log, limits(1));
    expect(r.findings.map((f) => f.state)).toEqual(["unresolved"]);
    expect(kinds(events)).toContain("host:note");
    expect(kinds(events)).toContain("host:ruling-overridden");
  });

  it("refuses a revision that cuts the lesson down", async () => {
    const { log, events } = memoryLog();
    const c = ctx();
    const models = script({
      review: async () => [finding()],
      answer: async (_ctx, open) => ({
        responses: [{ findingId: open[0]!.id, action: "fix", note: "Rewrote it.", evidence: [] }],
        revisedLesson: { content: "# Computed" },
      }),
    });
    await reviewLesson(c, models, log, limits(1));
    expect(c.lesson.content).toContain(WRONG);
    expect(events.find((e) => e.kind === "revision-refused")?.payload.reason).toMatch(/a cut, not a fix/);
  });

  it("accepts new findings only about text the round changed, so the loop converges", async () => {
    const { log, events } = memoryLog();
    const c = ctx();
    const fixes = [
      ["recomputes on every read, so keep it cheap", "recomputes whenever its inputs move"],
      ["recomputes whenever its inputs move", "recomputes only when a signal it read changes"],
    ];
    let round = 0;
    const models = script({
      review: async () => [finding()],
      answer: async (_ctx, open: OpenFinding[]) => {
        const [from, to] = fixes[round++]!;
        return {
          responses: open.map((f) => ({ findingId: f.id, action: "fix" as const, note: "Fixed.", evidence: [] })),
          revisedLesson: { content: c.lesson.content.replace(from!, to!) },
        };
      },
      rule: async (_ctx, _before, open) => ({
        rulings: open.map((f) => ({ findingId: f.id, verdict: "settled" as const, reason: "Ok." })),
        newFindings: round === 1
          ? [
              finding({ quote: "It is memoized between changes", category: "misleading", evidence: [] }),
              finding({ quote: "recomputes whenever its inputs move", category: "misleading", evidence: [] }),
            ]
          : [],
      }),
    });
    const r = await reviewLesson(c, models, log, limits(2));
    const discarded = events.filter((e) => e.kind === "finding-discarded");
    expect(discarded).toHaveLength(1);
    expect(discarded[0]!.payload.reasons).toEqual([expect.stringMatching(/new findings must be about what the revision changed/)]);
    expect(r.findings.map((f) => [f.id, f.round, f.state])).toEqual([
      ["L1-F1", 1, "fixed"],
      ["L1-F2", 2, "fixed"],
    ]);
  });

  it("lets a fix narrow an objective the sources cannot teach, and counts that as a change", async () => {
    const { log } = memoryLog();
    const c = ctx();
    const models = script({
      review: async () => [
        finding({ category: "objective", quote: "Explain when computed recomputes", evidence: [], problem: "Never taught." }),
      ],
      answer: async (_ctx, open) => ({
        responses: [{ findingId: open[0]!.id, action: "fix", note: "Narrowed.", evidence: [] }],
        revisedLesson: { content: c.lesson.content, objectives: ["Say that a computed signal is memoized"] },
      }),
      rule: async (_ctx, before, open) => {
        expect(before).toContain("Explain when computed recomputes");
        return { rulings: [{ findingId: open[0]!.id, verdict: "settled", reason: "Narrowed." }], newFindings: [] };
      },
    });
    const r = await reviewLesson(c, models, log, limits(2));
    expect(r.findings.map((f) => f.state)).toEqual(["fixed"]);
    expect(c.lesson.objectives).toEqual(["Say that a computed signal is memoized"]);
  });

  it("gives a finding the last ruling raised one more turn, and no more", async () => {
    const { log, events } = memoryLog();
    const c = ctx();
    const fixes = [
      ["recomputes on every read, so keep it cheap", "recomputes whenever its inputs move"],
      ["recomputes whenever its inputs move", "recomputes only when a signal it read changes"],
    ];
    let round = 0;
    const models = script({
      review: async () => [finding()],
      answer: async (_ctx, open: OpenFinding[]) => {
        const [from, to] = fixes[round++]!;
        return {
          responses: open.map((f) => ({ findingId: f.id, action: "fix" as const, note: "Fixed.", evidence: [] })),
          revisedLesson: { content: c.lesson.content.replace(from!, to!) },
        };
      },
      rule: async (_ctx, _before, open) => ({
        rulings: open.map((f) => ({ findingId: f.id, verdict: "settled" as const, reason: "Ok." })),
        // Each ruling raises one about the text its round wrote.
        newFindings: [finding({ quote: round === 1 ? "recomputes whenever its inputs move" : "recomputes only when a signal it read changes", category: "misleading", evidence: [] })],
      }),
    });
    const r = await reviewLesson(c, models, log, limits(1));
    expect(events.filter((e) => e.kind === "note").map((e) => e.payload.text)).toEqual([
      "one more turn for 1 finding(s) the last ruling raised",
    ]);
    expect(r.findings.map((f) => [f.id, f.round, f.state])).toEqual([
      ["L1-F1", 1, "fixed"],
      ["L1-F2", 2, "fixed"],
      ["L1-F3", 3, "unresolved"],
    ]);
    expect(r.rounds).toBe(3);
  });

  it("keeps a page the author read as a source of the lesson, checked like any other", async () => {
    const { log, events } = memoryLog();
    const c = ctx();
    const PAGE = "https://angular.dev/guide/signals";
    const models = script({
      review: async () => [finding({ category: "unsupported", evidence: [] })],
      answer: async (cx, open) => {
        // What readPage does when the author reads a page.
        cx.sources.push({ uri: PAGE, title: "Signals guide", text: "Computed signals are both lazily evaluated and memoized.", addedBy: "review" });
        return {
          responses: [
            {
              findingId: open[0]!.id,
              action: "challenge",
              note: "The official guide says so.",
              evidence: [{ source: PAGE, quote: "Computed signals are both lazily evaluated and memoized." }],
            },
          ],
        };
      },
      rule: async (_ctx, _before, open) => ({ rulings: [{ findingId: open[0]!.id, verdict: "settled", reason: "Proved." }], newFindings: [] }),
    });
    const r = await reviewLesson(c, models, log, limits(2));
    expect(events.find((e) => e.kind === "page-read")?.payload).toMatchObject({ url: PAGE, title: "Signals guide" });
    expect(events.find((e) => e.kind === "response")?.payload.evidence).toEqual([
      { source: PAGE, quote: "Computed signals are both lazily evaluated and memoized.", verified: true },
    ]);
    expect(r.findings.map((f) => f.state)).toEqual(["upheld"]);
    expect(r.pages.map((p) => p.uri)).toEqual([PAGE]);
    expect(c.lesson.sources).toEqual([SOURCE.uri, PAGE]);
  });

  it("reads a page for the author within the lesson's allowance, once each", async () => {
    const c = ctx();
    const fetched: string[] = [];
    const web: WebLookup = {
      read: async (url) => {
        fetched.push(url);
        if (url.includes("broken")) throw new Error("that page had almost no readable text");
        return { url, title: "Docs", text: `The official text of ${url}, long enough to quote.` };
      },
      pagesPerLesson: 2,
      searchesPerAnswer: 3,
    };
    expect(await readPage(c, web, { url: "https://docs.example/a" }, "submitAnswers")).toMatch(/cite it as source "https:\/\/docs.example\/a"/);
    expect(await readPage(c, web, { url: "https://docs.example/a" }, "submitAnswers")).toMatch(/^Already read/);
    expect(await readPage(c, web, { url: "https://docs.example/broken" }, "submitAnswers")).toMatch(/^Could not read that page: that page had almost no readable text/);
    await readPage(c, web, { url: "https://docs.example/b" }, "submitAnswers");
    expect(await readPage(c, web, { url: "https://docs.example/c" }, "submitAnswers")).toMatch(/^No more pages for this lesson/);
    expect(fetched).toEqual(["https://docs.example/a", "https://docs.example/broken", "https://docs.example/b"]);
    expect(c.sources.filter((s) => s.addedBy === "review").map((s) => s.uri)).toEqual(["https://docs.example/a", "https://docs.example/b"]);
  });

  it("records a lesson the reviewer could not review, and leaves it as written", async () => {
    const { log, events } = memoryLog();
    const r = await reviewLesson(ctx(), script({ review: async () => { throw new Error("overloaded"); } }), log, limits(2));
    expect(r).toMatchObject({ reviewed: false, findings: [] });
    expect(events.find((e) => e.kind === "error")?.payload).toMatchObject({ stage: "review", message: "overloaded" });
  });

  it("checks a repo: quote against the file in the copy, secrets redacted, and nothing outside it", async () => {
    const repo = await mkdtemp(path.join(tmpdir(), "review-repo-"));
    await mkdir(path.join(repo, "src"));
    await writeFile(path.join(repo, "src", "computed.ts"), "// Recomputes only when a signal it read has changed.\nconst key = 'sk-ant-abcdefghijklmnopqrstuvwxyz0123456789';\n");
    await writeFile(path.join(repo, ".env"), "TOKEN=recomputes only when a signal it read has changed\n");
    const { log, events } = memoryLog();
    const quote = "Recomputes only when a signal it read has changed";
    await reviewLesson(
      { ...ctx(), repo },
      script({
        review: async () => [
          finding({
            evidence: [
              { source: "repo:src/computed.ts", quote },
              { source: "repo:.env", quote },
              { source: "repo:../outside.ts", quote },
              { source: "repo:src/computed.ts", quote: "sk-ant-abcdefghijklmnopqrstuvwxyz0123456789" },
            ],
          }),
        ],
      }),
      log,
      limits(0),
    );
    expect(events.find((e) => e.kind === "finding")?.payload.evidence).toEqual([
      { source: "repo:src/computed.ts", quote, verified: true },
      { source: "repo:.env", quote, verified: false },
      { source: "repo:../outside.ts", quote, verified: false },
      { source: "repo:src/computed.ts", quote: "sk-ant-abcdefghijklmnopqrstuvwxyz0123456789", verified: false },
    ]);
    // Without a copy, a repo: quote proves nothing.
    const plain = memoryLog();
    await reviewLesson(ctx(), script({ review: async () => [finding({ evidence: [{ source: "repo:src/computed.ts", quote }] })] }), plain.log, limits(0));
    expect(plain.events.find((e) => e.kind === "finding")?.payload.evidence).toEqual([{ source: "repo:src/computed.ts", quote, verified: false }]);
    await rm(repo, { recursive: true, force: true });
  });
});

describe("a course's review", () => {
  it("passes only when nothing is unresolved and every lesson was reviewed", async () => {
    const run = async (models: ReviewModels) => {
      const { log, events } = memoryLog();
      const out = await reviewCourse({
        courseName: "Signals",
        audience: "devs",
        lessons: [lesson(), { ...lesson(), id: 2 }].map((l) => ({ lesson: l, sources: [SOURCE] })),
        instructions: null,
        log,
        buildLog: () => {},
        models,
        limits: limits(1),
      });
      return { out, events };
    };
    const clean = await run(script({}));
    expect(clean.out).toMatchObject({ status: "passed", summary: { lessons: 2, findings: 0, rounds: 1 } });
    expect(verifyChain(clean.events).ok).toBe(true);

    const stuck = await run(script({ review: async (c) => (c.lesson.id === 2 ? [finding()] : []) }));
    expect(stuck.out).toMatchObject({ status: "needs_attention", summary: { findings: 1, unresolved: 1, rounds: 2 } });
  });
});

describe("the record as its owner reads it", () => {
  it("threads each finding's argument and diffs each revision", async () => {
    const { reviewView, lineDiff } = await import("@/lib/course/review-view");
    const { log, events } = memoryLog();
    const c = ctx();
    await reviewLesson(
      c,
      script({
        review: async () => [finding()],
        answer: async (_ctx, open) => ({
          responses: [{ findingId: open[0]!.id, action: "fix", note: "Corrected.", evidence: [] }],
          revisedLesson: { content: c.lesson.content.replace("recomputes on every read, so keep it cheap", "recomputes only when a signal it read changes") },
        }),
        rule: async (_ctx, _before, open) => ({ rulings: [{ findingId: open[0]!.id, verdict: "settled", reason: "Matches now." }], newFindings: [] }),
      }),
      log,
      limits(2),
    );
    const [view] = reviewView(events);
    expect(view).toMatchObject({ lessonId: 1, title: "Computed", reviewed: true, revised: true });
    expect(view!.findings[0]).toMatchObject({ id: "L1-F1", state: "fixed", quote: WRONG });
    expect(view!.findings[0]!.thread.map((t) => [t.actor, t.label])).toEqual([
      ["author", "fix"],
      ["reviewer", "settled"],
    ]);
    expect(view!.revisions[0]!.diff.filter((d) => d.kind !== "same" && d.kind !== "gap").map((d) => d.kind)).toEqual(["del", "add"]);

    const diff = lineDiff(["a", "b", "c", "d", "e", "f", "g", "h"].join("\n"), ["a", "b", "c", "d", "X", "f", "g", "h"].join("\n"), 1);
    expect(diff).toEqual([
      { kind: "gap", text: "3 unchanged lines" },
      { kind: "same", text: "d" },
      { kind: "del", text: "e" },
      { kind: "add", text: "X" },
      { kind: "same", text: "f" },
      { kind: "gap", text: "2 unchanged lines" },
    ]);
  });
});
