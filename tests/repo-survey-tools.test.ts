import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Options, query } from "@anthropic-ai/claude-agent-sdk";
import { checkEvidence, checkSection, dossierSchema, SECTIONS } from "@/lib/course/repo/dossier";
import { agentOptions, repoTools, skillText, writeDossier } from "@/lib/course/repo/explorer";
import { READER_MODEL } from "@/lib/course/repo/ollama";
import { surveyRepo } from "@/lib/course/repo/survey";
import { runTool } from "@/lib/course/repo/tools";

/**
 * A small repository built here, with a docs folder, an ADR, CI, a locale
 * file, a test, a secrets file, a key pasted into code and a vendored folder,
 * and three commits, one of which reads like a decision.
 */

let repo: string;
const fakeKey = ["AKIA", "ABCDEFGHIJ234567"].join("");

function git(...args: string[]) {
  return execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], {
    cwd: repo,
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: process.platform === "win32" ? "nul" : "/dev/null" },
    encoding: "utf8",
  });
}

function put(rel: string, text: string) {
  mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
  writeFileSync(path.join(repo, rel), text);
}

beforeAll(() => {
  repo = mkdtempSync(path.join(os.tmpdir(), "repo-tools-"));
  git("init", "-q", "-b", "main");
  put("README.md", "# Shop\n\nSells things.\n");
  put("package.json", JSON.stringify({ name: "shop", scripts: { dev: "vite", test: "vitest run" }, dependencies: { react: "19" } }));
  put("src/index.ts", 'import { price } from "./billing/price";\nconsole.log(price(2));\n');
  put("src/billing/price.ts", "export class PriceRule {}\nexport const price = (n: number) => n * 2;\n");
  git("add", ".");
  git("commit", "-q", "-m", "Initial commit");

  put("src/billing/price.ts", "export class PriceRule {}\nexport const price = (n: number) => n * 3;\n");
  put("src/billing/price.test.ts", 'import { price } from "./price";\n');
  put("docs/adr/0001-use-postgres.md", "# Use Postgres\n");
  put(".github/workflows/ci.yml", "on: push\n");
  put("locales/en.json", '{"hello":"Hello"}\n');
  put(".env", "DATABASE_PASSWORD=hunter2hunter2\n");
  put("src/config.ts", `export const awsKey = "${fakeKey}";\n`);
  git("add", ".");
  git("commit", "-q", "-m", "Switch to Postgres instead of SQLite");

  put("src/billing/price.ts", "export class PriceRule {}\nexport const price = (n: number) => n * 4;\n");
  git("commit", "-q", "-am", "Raise prices");
  // Installed, not written: never surveyed.
  put("node_modules/left-pad/index.js", "module.exports = 1;\n");
});

afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe("surveyRepo", () => {
  it("finds what a newcomer would look for", async () => {
    const s = await surveyRepo(repo);
    expect(s.languages[0]).toEqual({ name: "TypeScript", files: 4 });
    expect(s.manifests).toEqual([
      expect.objectContaining({ path: "package.json", kind: "npm", name: "shop", scripts: { dev: "vite", test: "vitest run" }, dependencies: ["react"] }),
    ]);
    expect(s.docs).toEqual(expect.arrayContaining(["README.md", "docs/adr/0001-use-postgres.md"]));
    expect(s.adrs).toEqual(["docs/adr/0001-use-postgres.md"]);
    expect(s.ci).toEqual([".github/workflows/ci.yml"]);
    expect(s.i18n).toEqual(["locales/en.json"]);
    expect(s.tests.files).toBe(1);
    expect(s.entryPoints).toEqual(["src/index.ts"]);
    expect(s.tree).toEqual(expect.arrayContaining(["src/ (4)", "  billing/ (2)"]));
  });

  it("leaves out secrets files and installed folders", async () => {
    const s = await surveyRepo(repo);
    expect(s.hidden).toBe(1);
    expect(JSON.stringify(s)).not.toContain(".env");
    expect(JSON.stringify(s)).not.toContain("node_modules");
  });

  it("reads the history: hot files and decisions", async () => {
    const s = await surveyRepo(repo);
    expect(s.history.commits.map((c) => c.subject)).toEqual(["Raise prices", "Switch to Postgres instead of SQLite", "Initial commit"]);
    expect(s.history.hot).toEqual([{ path: "src/billing/price.ts", changes: 3 }]);
    expect(s.history.decisions.map((d) => d.subject)).toEqual(["Switch to Postgres instead of SQLite"]);
  });

  it("narrows to a folder, keeping the top-level files", async () => {
    const s = await surveyRepo(repo, "src/billing");
    expect(s.root).toBe("src/billing");
    expect(s.docs).toContain("README.md");
    expect(s.history.commits).toHaveLength(3);
    expect(s.entryPoints).toEqual([]);
  });
});

describe("runTool", () => {
  it("lists a folder without secrets", async () => {
    const out = await runTool(repo, "list", { dir: "" });
    expect(out).toContain("src/ (");
    expect(out).toContain("README.md");
    expect(out).not.toContain(".env");
    expect(out).not.toContain(".git/");
  });

  it("reads numbered lines", async () => {
    expect(await runTool(repo, "read", { path: "src/billing/price.ts", from: 2, to: 2 })).toBe(
      "src/billing/price.ts lines 2-2 of 3\n2| export const price = (n: number) => n * 4;",
    );
  });

  it("refuses secrets files and paths out of the copy", async () => {
    expect(await runTool(repo, "read", { path: ".env" })).toMatch(/^error: that file holds secrets/);
    expect(await runTool(repo, "read", { path: "../outside.txt" })).toMatch(/^error: that path is outside/);
    expect(await runTool(repo, "read", { path: ".git/config" })).toMatch(/^error: that path is outside/);
  });

  it("redacts a key pasted into code, in a read and in a search", async () => {
    const read = await runTool(repo, "read", { path: "src/config.ts" });
    expect(read).not.toContain(fakeKey);
    expect(read).toContain("[redacted]");
    const found = await runTool(repo, "search", { pattern: "awsKey" });
    expect(found).toContain("src/config.ts:1:");
    expect(found).not.toContain(fakeKey);
  });

  it("searches, with a file filter, and says when nothing matched", async () => {
    expect(await runTool(repo, "search", { pattern: "class PriceRule", glob: "*.ts" })).toBe("src/billing/price.ts:1:export class PriceRule {}");
    expect(await runTool(repo, "search", { pattern: "nothing-like-this" })).toBe("no matches");
    expect(await runTool(repo, "search", { pattern: "hunter2" })).toBe("no matches");
    expect(await runTool(repo, "search", { pattern: "(" })).toMatch(/^error: /);
  });

  it("gives a file's history and shows a commit without its secrets file", async () => {
    const hist = await runTool(repo, "history", { path: "src/billing/price.ts" });
    expect(hist.split("\n")).toHaveLength(3);
    const sha = hist.split("\n")[1]!.split(" ")[0]!;
    const shown = await runTool(repo, "show", { commit: sha });
    expect(shown).toContain("Switch to Postgres instead of SQLite");
    expect(shown).toContain("docs/adr/0001-use-postgres.md");
    expect(shown).not.toContain("hunter2");
    expect(shown).not.toContain(fakeKey);
    expect(await runTool(repo, "show", { commit: "--help" })).toMatch(/^error: give a commit hash/);
  });

  it("answers an unknown tool with an error, not an exception", async () => {
    expect(await runTool(repo, "rm", {})).toBe("error: no tool called rm");
  });
});

describe("checkEvidence", () => {
  it("holds a quote on its line, or near it, and nothing else", async () => {
    expect(await checkEvidence(repo, { path: "src/billing/price.ts", line: 1, quote: "export class  PriceRule" })).toBe(true);
    expect(await checkEvidence(repo, { path: "src/billing/price.ts", line: 3, quote: "class PriceRule" })).toBe(true);
    expect(await checkEvidence(repo, { path: "src/billing/price.ts", line: 40, quote: "class PriceRule" })).toBe(false);
    expect(await checkEvidence(repo, { path: "src/billing/price.ts", line: 1, quote: "class DiscountRule" })).toBe(false);
    expect(await checkEvidence(repo, { path: "src/nope.ts", line: 1, quote: "anything" })).toBe(false);
  });

  it("never holds a quote from a secrets file, or a redacted value", async () => {
    expect(await checkEvidence(repo, { path: ".env", line: 1, quote: "DATABASE_PASSWORD" })).toBe(false);
    expect(await checkEvidence(repo, { path: "src/config.ts", line: 1, quote: fakeKey })).toBe(false);
  });

  it("holds a quote from a commit message", async () => {
    const sha = (await runTool(repo, "history", { path: "docs" })).split(" ")[0]!;
    expect(await checkEvidence(repo, { commit: sha, quote: "instead of SQLite" })).toBe(true);
    expect(await checkEvidence(repo, { commit: sha, quote: "instead of MySQL" })).toBe(false);
  });
});

describe("checkSection", () => {
  it("keeps what holds, drops what doesn't, and counts both", async () => {
    const tally = { kept: 0, dropped: 0, examples: [] as string[] };
    const out = await checkSection(
      repo,
      {
        modules: [
          { name: "billing", path: "src/billing", purpose: "prices", evidence: [{ path: "src/billing/price.ts", line: 1, quote: "PriceRule" }, { path: "x.ts", line: 1, quote: "nope" }] },
          { name: "made up", path: "src/auth", purpose: "logins", evidence: [{ path: "src/auth/login.ts", line: 3, quote: "login()" }] },
        ],
        files: [{ path: "README.md", why: "start here" }, { path: "src/ghost.ts", why: "imagined" }],
      },
      tally,
    );
    expect(out).toEqual({
      modules: [{ name: "billing", path: "src/billing", purpose: "prices", evidence: [{ path: "src/billing/price.ts", line: 1, quote: "PriceRule" }] }],
      files: [{ path: "README.md", why: "start here" }],
    });
    expect(tally).toEqual({ kept: 2, dropped: 2, examples: ["made up", "landmark src/ghost.ts"] });
  });
});

describe("the explorer", () => {
  const GOAL = "Get new shop developers productive";
  const done = (structured_output: unknown, extra: object = {}) => ({
    type: "result",
    subtype: "success",
    is_error: false,
    structured_output,
    num_turns: 7,
    duration_ms: 42_000,
    total_cost_usd: 0,
    ...extra,
  });
  /** A stand-in for the SDK's query(): records what it was given, yields the messages. */
  const fake = (messages: unknown[], seen: { prompt?: string; options?: Options }) =>
    (({ prompt, options }: { prompt: string; options: Options }) => {
      seen.prompt = prompt;
      seen.options = options;
      return (async function* () {
        yield* messages;
      })();
    }) as unknown as typeof query;

  it("describes every section in one schema, the three always required", () => {
    const schema = dossierSchema() as { properties: Record<string, { description: string }>; required: string[] };
    expect(schema.required).toEqual(["domain", "essentials", "landmarks", "questions"]);
    expect(Object.keys(schema.properties)).toHaveLength(SECTIONS.length + 1);
    expect(schema.properties.trace!.description).toMatch(/only if there is code; otherwise leave it out\.$/);
    expect(schema.properties.domain!.description).toMatch(/Always fill it\.$/);
    const one = dossierSchema(["essentials"]) as { properties: object; required: string[] };
    expect(Object.keys(one.properties)).toEqual(["essentials", "questions"]);
    expect(one.required).toEqual(["essentials", "questions"]);
    // A section that is one list is the list itself: one level less to get wrong.
    for (const id of ["essentials", "loop", "conventions", "decisions", "landmarks"]) {
      expect((schema.properties[id] as unknown as { type: string }).type).toBe("array");
    }
  });

  it("gives the agent our tools only, no settings from disk, the skill and the goal", async () => {
    const skill = await skillText();
    expect(skill.startsWith("# Map a repository")).toBe(true);
    const o = agentOptions(repo, "/tmp/agent-home", { goal: GOAL, skill, log: () => undefined });
    expect(o).toMatchObject({
      model: READER_MODEL,
      tools: [],
      allowedTools: ["mcp__repo__*"],
      permissionMode: "dontAsk",
      settingSources: [],
      cwd: "/tmp/agent-home",
      settings: { autoCompactWindow: 100_000 },
    });
    expect(o.systemPrompt).toContain("## The answer");
    expect(o.systemPrompt).toContain(`## The creator's goal\n\n"${GOAL}"`);
    expect(o.outputFormat).toEqual({ type: "json_schema", schema: dossierSchema() });
    // Ollama by default: the local endpoint, and no API key or database URL from this process.
    expect(o.env).toMatchObject({ ANTHROPIC_BASE_URL: "http://127.0.0.1:11434", ANTHROPIC_AUTH_TOKEN: "ollama", ANTHROPIC_API_KEY: "", HOME: "/tmp/agent-home" });
    expect(Object.keys(o.env!)).not.toContain("DATABASE_URL");
    expect(o.env!.CLAUDE_STREAM_IDLE_TIMEOUT_MS).toBe("1800000");
  });

  it("reads through the tools, secrets filter included", async () => {
    const lines: string[] = [];
    const tools = repoTools(repo, (l) => lines.push(l));
    expect(tools.map((t) => t.name)).toEqual(["list", "read", "search", "history", "show"]);
    const read = tools.find((t) => t.name === "read")!;
    const text = (r: unknown) => (r as { content: { text: string }[] }).content[0]!.text;
    expect(text(await read.handler({ path: "src/billing/price.ts" }, {}))).toContain("2| export const price");
    expect(text(await read.handler({ path: ".env" }, {}))).toMatch(/^error:/);
    expect(lines).toEqual(["  read src/billing/price.ts", "  read .env"]);
  });

  it("keeps only the checked claims of the agent's answer", async () => {
    const seen: { prompt?: string; options?: Options } = {};
    const run = fake(
      [
        { type: "assistant", message: { id: "m1", content: [{ type: "thinking", thinking: "x" }], usage: { input_tokens: 900, cache_read_input_tokens: 100, output_tokens: 0 } } },
        { type: "assistant", message: { id: "m1", content: [{ type: "tool_use", name: "mcp__repo__read", input: {} }], usage: { input_tokens: 900, cache_read_input_tokens: 100, output_tokens: 0 } } },
        { type: "user", message: { content: [{ type: "tool_result", is_error: true, content: "Invalid input: path is required" }] } },
        { type: "assistant", message: { id: "m2", content: [{ type: "tool_use", name: "StructuredOutput", input: { essentials: '{"points": []}', domain: { points: [], about: { x: 1 } }, questions: ["q"] } }], usage: { input_tokens: 1200, output_tokens: 0 } } },
        { type: "system", subtype: "compact_boundary" },
        done({
          domain: {
            summary: "A shop",
            audience: "developers",
            evidence: [{ path: "src/billing/price.ts", line: 1, quote: "PriceRule" }],
            glossary: [{ term: "rule", meaning: "made up", evidence: [{ path: "src/auth.ts", line: 1, quote: "login" }] }],
          },
          essentials: [{ kind: "rule", point: "Prices are times four", detail: "", evidence: [{ path: "src/billing/price.ts", line: 2, quote: "n * 4" }] }],
          landmarks: [{ path: "README.md", why: "start here" }, { path: "src/ghost.ts", why: "imagined" }],
          questions: ["Why four?", "Why four?", " "],
        }),
      ],
      seen,
    );
    const lines: string[] = [];
    const d = await writeDossier(repo, await surveyRepo(repo), { name: "shop", commit: "abc", goal: GOAL }, { run, log: (l) => lines.push(l) });
    expect(seen.prompt).toContain("Manifest package.json (npm) scripts: dev=vite; test=vitest run");
    expect(d.picked).toEqual(["domain", "essentials", "landmarks"]);
    expect(d.sections.domain).toMatchObject({ summary: "A shop", glossary: [] });
    expect(d.sections.essentials).toHaveLength(1);
    expect(d.sections.landmarks).toEqual([{ path: "README.md", why: "start here" }]);
    expect(d.checked).toMatchObject({ kept: 3, dropped: 2, examples: ["rule", "landmark src/ghost.ts"] });
    expect(d.questions).toEqual(["Why four?"]);
    expect(lines.filter((l) => l.startsWith("turn "))).toEqual(["turn 1: 1000 tokens in", "turn 2: 1200 tokens in"]);
    expect(lines).toContain("compacted the conversation");
    expect(lines).toContain('  refused: "Invalid input: path is required"');
    expect(lines).toContain("  StructuredOutput {essentials: string(14 chars), domain: {points: array(0), about: object}, questions: array(1)}");
    expect(lines.filter((l) => l.includes("mcp__repo__"))).toEqual([]);
    expect(lines.at(-1)).toBe("explored in 7 turns, 42s");
  });

  it("says plainly when the agent stops without an answer", async () => {
    const run = fake([{ type: "result", subtype: "error_max_turns", is_error: true, num_turns: 80, duration_ms: 1 }], {});
    await expect(writeDossier(repo, await surveyRepo(repo), { name: "shop", commit: "abc", goal: GOAL }, { run })).rejects.toThrow(
      "The code reader stopped without a fact sheet (error_max_turns).",
    );
    const said = fake([{ type: "result", subtype: "success", is_error: false, result: "Here is   the JSON you asked for", num_turns: 2, duration_ms: 1 }], {});
    await expect(writeDossier(repo, await surveyRepo(repo), { name: "shop", commit: "abc", goal: GOAL }, { run: said })).rejects.toThrow(
      'The code reader stopped without a fact sheet (success): "Here is the JSON you asked for".',
    );
  });
});
