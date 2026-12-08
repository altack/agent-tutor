import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CourseSnapshot, Lesson } from "@/lib/course/types";
import { embed, FIGURE_CSP } from "@/lib/course/figure-page";

/**
 * Figures: pages the builder makes ahead of time with the Anatomy skill.
 *
 * They are the one part of a snapshot that is script, so the tests pin the two
 * things that keep them harmless and out of the way: the page is stored apart
 * from the lesson (the lesson JSON and the tutor never carry it), and the page
 * is served under a policy that sandboxes it.
 */

let root: string;
let mod: typeof import("@/lib/course/snapshot");

const COURSE = "figures";
const DARK = "<!doctype html><html><body class=\"iso\" data-theme=\"dark\"><svg></svg></body></html>";
const LIGHT = "<!doctype html><html><body class=\"iso\" data-theme=\"light\"><svg></svg></body></html>";

function course(lessons: Lesson[]): Omit<CourseSnapshot, "dir" | "version" | "courseId"> {
  return {
    createdAt: "2026-01-01T00:00:00.000Z",
    sourceManifest: { sources: [], fetchedAt: "2026-01-01T00:00:00.000Z" },
    metadata: {
      name: "Figures",
      slug: "figures",
      description: "d",
      difficulty: "beginner",
      language: "en",
      tags: [],
      estimatedHours: 1,
      targetAudience: "t",
      prerequisites: [],
    },
    agentConfig: {
      persona: { name: "T", personality: "p", expertise: [], tone: "casual" },
      pedagogy: {
        approach: "code-first",
        pacing: "adaptive",
        maxConceptsPerMessage: 1,
        alwaysShowCodeFirst: true,
        useRunningExample: false,
        runningExampleSuggestions: [],
        challengeAfterEachConcept: true,
      },
      commands: {},
      systemPromptExtensions: "",
    },
    runtime: { languages: ["typescript"] },
    phases: [{ id: "0", title: "P", lessons }],
  };
}

const withFigures: Lesson[] = [
  {
    id: 1,
    title: "Signals",
    estimatedMinutes: 5,
    objectives: [],
    content: "# Signals",
    figures: [
      { id: "signal-graph", title: "The graph", caption: "Writes flow down.", html: DARK, htmlLight: LIGHT },
      { id: "dark-only", title: "Dark only", caption: "", html: DARK },
    ],
  },
  { id: 2, title: "Plain", estimatedMinutes: 5, objectives: [], content: "# Plain" },
];

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "agent-tutor-fig-"));
  process.env.SNAPSHOT_ROOT = root;
  process.env.AGENT_TUTOR_ROLE = "builder";
  mod = await import("@/lib/course/snapshot");
  await mod.writeSnapshot({ courseId: COURSE, version: "1.0.0", snapshot: course(withFigures) });
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true }).catch(() => {});
});

describe("figures in a snapshot", () => {
  it("stores each page apart from the lesson, which keeps only the reference", async () => {
    const dir = path.join(root, COURSE, "1.0.0");
    expect((await readdir(path.join(dir, "figures"))).sort()).toEqual([
      "dark-only.html",
      "signal-graph-light.html",
      "signal-graph.html",
    ]);

    const raw = await readFile(path.join(dir, "lessons", "1.json"), "utf8");
    expect(raw).not.toContain("<svg");
    expect(JSON.parse(raw).figures).toEqual([
      { id: "signal-graph", title: "The graph", caption: "Writes flow down." },
      { id: "dark-only", title: "Dark only", caption: "" },
    ]);

    const manifest = JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8"));
    expect(manifest.phases[0].lessons[0].figureIds).toEqual(["signal-graph", "dark-only"]);
    expect(manifest.checksums["figures/signal-graph.html"]).toMatch(/^[0-9a-f]{64}$/);

    const loaded = await mod.loadSnapshot(COURSE, "1.0.0");
    const lesson = await mod.readLesson(loaded, 1);
    expect(lesson.figures?.map((f) => f.html)).toEqual([undefined, undefined]);
  });

  it("writes no figures key for a lesson that has none", async () => {
    const raw = await readFile(path.join(root, COURSE, "1.0.0", "lessons", "2.json"), "utf8");
    expect(JSON.parse(raw)).not.toHaveProperty("figures");
  });

  it("serves the page in the theme asked for, falling back to dark", async () => {
    const loaded = await mod.loadSnapshot(COURSE, "1.0.0");
    expect(await mod.readFigure(loaded, "signal-graph", "dark")).toBe(DARK);
    expect(await mod.readFigure(loaded, "signal-graph", "light")).toBe(LIGHT);
    expect(await mod.readFigure(loaded, "dark-only", "light")).toBe(DARK);
  });

  it("refuses a missing figure and one whose id could leave the directory", async () => {
    const loaded = await mod.loadSnapshot(COURSE, "1.0.0");
    await expect(mod.readFigure(loaded, "nope", "dark")).rejects.toThrow(mod.SnapshotError);
    await expect(mod.readFigure(loaded, "../lessons/1", "dark")).rejects.toThrow(/invalid figureId/);
    await expect(mod.readFigure(loaded, "../../x", "light")).rejects.toThrow(/invalid figureId/);
  });

  it("reads a version back whole, so a republish carries every figure page over", async () => {
    const { version, snapshot } = await mod.loadDefinition(COURSE, "1.0.0");
    expect(version).toBe("1.0.0");
    const [first, second] = snapshot.phases[0].lessons;
    expect(first.content).toBe("# Signals");
    expect(first.figures).toEqual([
      { id: "signal-graph", title: "The graph", caption: "Writes flow down.", html: DARK, htmlLight: LIGHT },
      // No light page was written, so none is invented on the way back.
      { id: "dark-only", title: "Dark only", caption: "", html: DARK },
    ]);
    expect(second.figures).toBeUndefined();

    await mod.writeSnapshot({ courseId: COURSE, version: "1.0.1", snapshot });
    const again = await mod.loadSnapshot(COURSE, "1.0.1");
    expect(await mod.readFigure(again, "signal-graph", "light")).toBe(LIGHT);
    expect((await readdir(path.join(root, COURSE, "1.0.1", "figures"))).sort()).toEqual([
      "dark-only.html",
      "signal-graph-light.html",
      "signal-graph.html",
    ]);
  });

  it("refuses to publish a figure without a page, or with an unsafe id", async () => {
    const noPage: Lesson[] = [
      { ...withFigures[1], figures: [{ id: "empty", title: "t", caption: "c" }] },
    ];
    await expect(
      mod.writeSnapshot({ courseId: COURSE, version: "2.0.0", snapshot: course(noPage) }),
    ).rejects.toThrow(/has no page/);

    const badId: Lesson[] = [
      { ...withFigures[1], figures: [{ id: "../escape", title: "t", caption: "c", html: DARK }] },
    ];
    await expect(
      mod.writeSnapshot({ courseId: COURSE, version: "3.0.0", snapshot: course(badId) }),
    ).rejects.toThrow(/invalid figure id/);

    // "-light" is the light page's suffix: "x-light" would overwrite x's.
    const suffix: Lesson[] = [
      { ...withFigures[1], figures: [{ id: "signal-graph-light", title: "t", caption: "c", html: DARK }] },
    ];
    await expect(
      mod.writeSnapshot({ courseId: COURSE, version: "4.0.0", snapshot: course(suffix) }),
    ).rejects.toThrow(/invalid figure id/);
  });
});

describe("the served figure page", () => {
  it("is sandboxed with no network, and only this app may frame it", () => {
    const directives = FIGURE_CSP.split(";").map((d) => d.trim());
    expect(directives).toContain("sandbox allow-scripts");
    expect(directives).toContain("default-src 'none'");
    expect(directives).toContain("frame-ancestors 'self'");
    // allow-same-origin would hand the page the app's origin, cookies included.
    expect(FIGURE_CSP).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups|allow-forms/);
    expect(FIGURE_CSP).not.toMatch(/connect-src|https?:/);
  });

  it("injects the height reporter before </body>, or appends it when there is none", () => {
    const out = embed(DARK);
    expect(out.indexOf("agentTutorFigure")).toBeGreaterThan(out.indexOf("<svg"));
    expect(out.indexOf("agentTutorFigure")).toBeLessThan(out.indexOf("</body>"));
    expect(out.match(/<\/body>/g)).toHaveLength(1);

    const bare = embed("<svg></svg>");
    expect(bare.startsWith("<svg></svg>")).toBe(true);
    expect(bare).toContain("agentTutorFigure");

    // Case-insensitive.
    expect(embed("<BODY>x</BODY>")).toMatch(/x<style>.*<\/script><\/BODY>$/);
  });

  it("lands after the page's own scripts, not inside one that mentions </body>", () => {
    // The kit inlined by kitScript() carries pageHtml's template, `</body>`
    // included. Splicing there broke every figure's script in the browser.
    const page =
      '<html><body><svg class="iso-svg"></svg>' +
      '<script>const t = `<body>${b}</body></html>`; window.ok = 1;</script>' +
      "</body></html>";
    const out = embed(page);
    const kit = out.indexOf("window.ok = 1;</script>");
    expect(kit).toBeGreaterThan(0);
    expect(out.indexOf("agentTutorFigure")).toBeGreaterThan(kit);
    expect(out.endsWith("</script></body></html>")).toBe(true);
    // The kit's script is intact: its template text still precedes its close.
    expect(out).toContain("const t = `<body>${b}</body></html>`; window.ok = 1;</script>");
  });
});
