import { createSdkMcpServer, query, tool, type Options, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { checkSection, dossierSchema, SECTIONS, type Dossier, type SectionId } from "./dossier";
import { ollamaUrl, READER_MODEL, REPO_EXPLORER, REPO_MODEL } from "./ollama";
import type { Survey } from "./survey";
import { REPO_TOOLS, runTool } from "./tools";

/**
 * The explorer: an agent (the Claude Agent SDK, the library form of
 * `claude -p`) maps the repository by the map-repository skill, to the
 * creator's goal, and hands back the dossier as structured output. The host
 * then checks every quote against the copy (dossier.ts).
 *
 * The provider is a setting (`REPO_EXPLORER`, ollama.ts): Claude through the
 * API key, or a local model through Ollama's Anthropic-compatible API. The
 * agent, the skill and the tools are the same either way.
 *
 * The agent gets our five tools and nothing else: no built-in file tools, no
 * shell, no web, so every read goes through the secrets filter and stays in
 * the copy. It loads no settings from disk and runs in an empty folder of its
 * own, because a cloned repository's `.claude` folder (hooks, MCP servers) is
 * content, not configuration.
 */

const SKILL_FILE = path.resolve(process.env.REPO_SKILL ?? "skills/map-repository/SKILL.md");

/** Turns before the agent must answer. */
const MAX_TURNS = Number(process.env.REPO_EXPLORE_TURNS ?? 80);

/** The skill's instructions, without its frontmatter. */
export async function skillText(): Promise<string> {
  const text = await fs.readFile(SKILL_FILE, "utf8");
  return text.replace(/^---\n[\s\S]*?\n---\n/, "").trim();
}

/** The creator's goal, as the prompts quote it. */
function quoted(goal: string): string {
  const g = goal.replace(/\s+/g, " ").trim().slice(0, 1_000);
  return g ? `"${g}"` : "(none given: find out what the repository is for)";
}

export function systemPrompt(skill: string, goal: string): string {
  return `${skill}\n\n## The creator's goal\n\n${quoted(goal)}`;
}

/** The scan, as the agent first reads it: short, plain, the useful parts first. */
export function surveyBrief(s: Survey, name: string): string {
  const lines: string[] = [`Repository: ${name}${s.root ? `, folder ${s.root}` : ""}. ${s.files} files.`];
  if (s.languages.length) lines.push(`Languages: ${s.languages.slice(0, 8).map((l) => `${l.name} (${l.files})`).join(", ")}.`);
  if (s.entryPoints.length) lines.push(`Likely entry points: ${s.entryPoints.join(", ")}.`);
  for (const m of s.manifests.slice(0, 10)) {
    const scripts = m.scripts ? ` scripts: ${Object.entries(m.scripts).slice(0, 12).map(([k, v]) => `${k}=${v}`).join("; ")}` : "";
    const deps = m.dependencies?.length ? ` deps: ${m.dependencies.slice(0, 25).join(", ")}` : "";
    lines.push(`Manifest ${m.path} (${m.kind})${scripts}${deps}`);
  }
  const listed = (label: string, items: string[], max = 25) => {
    if (items.length) lines.push(`${label}: ${items.slice(0, max).join(", ")}${items.length > max ? ` (+${items.length - max})` : ""}.`);
  };
  listed("Docs", s.docs);
  listed("Decision records", s.adrs);
  listed("Ownership files", s.ownership);
  listed("CI", s.ci);
  listed("Translations", s.i18n, 10);
  listed("Diagrams", s.diagrams, 10);
  lines.push(`Tests: ${s.tests.files} files${s.tests.folders.length ? ` in ${s.tests.folders.slice(0, 8).join(", ")}` : ""}.`);
  if (s.history.hot.length) lines.push(`Most changed lately: ${s.history.hot.slice(0, 12).map((h) => `${h.path} (${h.changes})`).join(", ")}.`);
  if (s.history.decisions.length) lines.push(`Commits that read like decisions: ${s.history.decisions.slice(0, 10).map((d) => `${d.sha} "${d.subject}"`).join("; ")}.`);
  if (s.history.commits.length) lines.push(`Recent commits: ${s.history.commits.slice(0, 12).map((c) => `${c.sha} ${c.date} "${c.subject}"`).join("; ")}.`);
  lines.push("Folders:", ...s.tree.slice(0, 80));
  return lines.join("\n");
}

/** Our five tools as the agent's tools, each confined to the copy (tools.ts). */
export function repoTools(repo: string, log: (line: string) => void) {
  return REPO_TOOLS.map((spec) => {
    const shape: Record<string, z.ZodType> = {};
    for (const [key, p] of Object.entries(spec.parameters.properties)) {
      const t = (p.type === "number" ? z.number() : z.string()).describe(p.description);
      shape[key] = spec.parameters.required.includes(key) ? t : t.optional();
    }
    return tool(
      spec.name,
      spec.description,
      shape,
      async (args) => {
        log(`  ${spec.name} ${Object.values(args).join(" ").slice(0, 100)}`);
        return { content: [{ type: "text" as const, text: await runTool(repo, spec.name, args) }] };
      },
      { annotations: { readOnlyHint: true, openWorldHint: false }, alwaysLoad: true },
    );
  });
}

/** What the agent's process gets: the provider's variables and little else. */
export function agentEnv(home: string): Record<string, string | undefined> {
  const keep = ["PATH", "LANG", "SystemRoot", "TEMP", "TMP", "TMPDIR"];
  const env: Record<string, string | undefined> = Object.fromEntries(keep.map((k) => [k, process.env[k]]));
  Object.assign(env, {
    HOME: home,
    USERPROFILE: home,
    CLAUDE_CONFIG_DIR: path.join(home, ".claude"),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    CLAUDE_AGENT_SDK_CLIENT_APP: "agent-tutor",
  });
  if (REPO_EXPLORER === "anthropic") return { ...env, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY };
  // Ollama's Anthropic-compatible API; whatever model Claude Code reaches
  // for, it is the local one. Ollama sends nothing while the model writes a
  // tool call, which on a laptop CPU can take minutes; Claude Code's stream
  // watchdog, set for a cloud API, would cut and resend the request, so it
  // gets its longest wait (30 minutes).
  return {
    ...env,
    CLAUDE_STREAM_IDLE_TIMEOUT_MS: "1800000",
    ANTHROPIC_BASE_URL: ollamaUrl(),
    ANTHROPIC_AUTH_TOKEN: "ollama",
    ANTHROPIC_API_KEY: "",
    ANTHROPIC_DEFAULT_OPUS_MODEL: READER_MODEL,
    ANTHROPIC_DEFAULT_SONNET_MODEL: READER_MODEL,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: READER_MODEL,
  };
}

/** A tool call's input, two levels deep, by type: `{essentials: {points: array(26)}, questions: array(8)}`. */
export function shape(input: unknown, depth = 2): string {
  if (Array.isArray(input)) return `array(${input.length})`;
  if (typeof input === "string") return `string(${input.length} chars)`;
  if (!input || typeof input !== "object") return input === null ? "null" : typeof input;
  if (depth === 0) return "object";
  return `{${Object.entries(input).map(([k, v]) => `${k}: ${shape(v, depth - 1)}`).join(", ")}}`;
}

/** The agent's options, for a copy at `repo`, in its own empty folder `home`. */
export function agentOptions(repo: string, home: string, opts: { goal: string; skill: string; only?: SectionId[]; log: (line: string) => void }): Options {
  return {
    model: REPO_EXPLORER === "anthropic" ? REPO_MODEL : READER_MODEL,
    systemPrompt: systemPrompt(opts.skill, opts.goal),
    tools: [],
    mcpServers: { repo: createSdkMcpServer({ name: "repo", tools: repoTools(repo, opts.log) }) },
    allowedTools: ["mcp__repo__*"],
    permissionMode: "dontAsk",
    settingSources: [],
    outputFormat: { type: "json_schema", schema: dossierSchema(opts.only) },
    cwd: home,
    env: agentEnv(home),
    maxTurns: MAX_TURNS,
    // Claude thinks as it needs (adaptive, the default), at high effort.
    // The local model's window is READER_CTX; compact well before it.
    ...(REPO_EXPLORER === "anthropic" ? { effort: "high" as const } : { settings: { autoCompactWindow: 100_000 } }),
  };
}

/** The whole dossier: the agent's map of the repository, checked and counted. */
export async function writeDossier(
  repo: string,
  survey: Survey,
  meta: { name: string; commit: string; goal: string },
  opts: { log?: (line: string) => void; only?: SectionId[]; run?: typeof query } = {},
): Promise<Dossier> {
  const log = opts.log ?? (() => undefined);
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "repo-agent-"));
  const errors: string[] = [];
  let result: Extract<SDKMessage, { type: "result" }> | null = null;
  try {
    const options = agentOptions(repo, home, { goal: meta.goal, skill: await skillText(), only: opts.only, log });
    options.stderr = (data) => errors.push(data);
    log(`exploring with ${options.model} (${REPO_EXPLORER})`);
    // The SDK sends a reply as one message per block (thinking, then a tool
    // call), all with the reply's id: one turn per id.
    const turns = new Set<string>();
    const prompt = `${surveyBrief(survey, meta.name)}\n\nMap this repository for the course.`;
    for await (const msg of (opts.run ?? query)({ prompt, options })) {
      if (msg.type === "assistant") {
        if (!turns.has(msg.message.id)) {
          turns.add(msg.message.id);
          const u = msg.message.usage;
          log(`turn ${turns.size}: ${u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)} tokens in`);
        }
        // Our tools log themselves when they run; any other call (the final
        // answer, or one that failed before running) is logged here, with
        // the shape of what it was given.
        for (const block of msg.message.content) {
          if (block.type === "tool_use" && !block.name.startsWith("mcp__repo__")) log(`  ${block.name} ${shape(block.input)}`);
        }
      } else if (msg.type === "user") {
        for (const block of Array.isArray(msg.message.content) ? msg.message.content : []) {
          if (typeof block === "object" && block.type === "tool_result" && block.is_error) {
            log(`  refused: ${JSON.stringify(block.content).slice(0, 160)}`);
          }
        }
      } else if (msg.type === "system" && msg.subtype === "compact_boundary") {
        log("compacted the conversation");
      } else if (msg.type === "result") {
        result = msg;
      }
    }
  } catch (err) {
    if (!result) throw new Error(`The code reader failed: ${(err as Error).message}${errors.length ? ` (${errors.join("").slice(-300)})` : ""}`);
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }

  const r = result as Extract<SDKMessage, { type: "result" }> | null;
  if (!r || r.subtype !== "success" || r.is_error || !r.structured_output) {
    const said = r && "result" in r && r.result ? `: "${r.result.replace(/\s+/g, " ").slice(0, 300)}"` : "";
    throw new Error(`The code reader stopped without a fact sheet (${r?.subtype ?? "no result"})${said}.`);
  }
  const out = r.structured_output as Record<string, unknown>;
  const dossier: Dossier = {
    commit: meta.commit,
    goal: meta.goal,
    picked: [],
    sections: {},
    questions: [],
    checked: { kept: 0, dropped: 0, examples: [] },
  };
  for (const section of SECTIONS) {
    if (!out[section.id] || typeof out[section.id] !== "object") continue;
    const before = { ...dossier.checked };
    const checked = (await checkSection(repo, out[section.id], dossier.checked)) as Dossier["sections"][SectionId];
    if (checked) dossier.sections[section.id] = checked;
    dossier.picked.push(section.id);
    log(`explored ${section.id}: ${dossier.checked.kept - before.kept} kept, ${dossier.checked.dropped - before.dropped} dropped`);
  }
  if (Array.isArray(out.questions)) {
    dossier.questions = [...new Set(out.questions.filter((q): q is string => typeof q === "string" && q.trim().length > 0).map((q) => q.trim().slice(0, 300)))].slice(0, 30);
  }
  log(`explored in ${r.num_turns} turns, ${Math.round(r.duration_ms / 1000)}s${r.total_cost_usd ? `, $${r.total_cost_usd.toFixed(2)}` : ""}`);
  return dossier;
}
