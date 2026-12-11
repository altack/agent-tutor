import { promises as fs } from "node:fs";
import path from "node:path";
import { localGit } from "./git";
import { isSecretPath, redactSecrets } from "./secrets";

/**
 * What a model may do with a repository copy: list a folder, read lines,
 * search, see a file's history, see a commit. Read-only, inside the copy,
 * secrets filtered here rather than asked of the model, every answer capped so
 * one call can't fill the context window.
 *
 * The same tools serve the explorer (a local model through Ollama, or Claude)
 * and the adversarial reviewer; later, the lesson writers.
 */

export const TOOL_LIMITS = {
  /** Characters one tool answer may return. */
  maxChars: 8_000,
  /** Lines one read may return. */
  maxLines: 200,
  searchHits: 40,
  listEntries: 120,
  historyCommits: 15,
};

export type ToolSpec = {
  name: string;
  description: string;
  parameters: { type: "object"; properties: Record<string, { type: string; description: string }>; required: string[] };
};

export const REPO_TOOLS: ToolSpec[] = [
  {
    name: "list",
    description: "List a folder of the repository: subfolders with file counts, then files with sizes.",
    parameters: {
      type: "object",
      properties: { dir: { type: "string", description: 'Folder path relative to the repository root; "" for the root.' } },
      required: ["dir"],
    },
  },
  {
    name: "read",
    description: `Read lines of a file, numbered. At most ${TOOL_LIMITS.maxLines} lines per call.`,
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path relative to the repository root." },
        from: { type: "number", description: "First line, from 1." },
        to: { type: "number", description: "Last line." },
      },
      required: ["path"],
    },
  },
  {
    name: "search",
    description: "Search the files for a regular expression (case-insensitive). Returns path:line: text.",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "A regular expression (POSIX extended)." },
        glob: { type: "string", description: 'Optional file filter, like "*.ts" or "src/**/*.py".' },
      },
      required: ["pattern"],
    },
  },
  {
    name: "history",
    description: "The latest commits that changed a file or folder: short hash, date, subject.",
    parameters: {
      type: "object",
      properties: { path: { type: "string", description: 'File or folder path; "" for the whole repository.' } },
      required: ["path"],
    },
  },
  {
    name: "show",
    description: "One commit: its message, the files it changed, and the change itself (cut short if long).",
    parameters: {
      type: "object",
      properties: { commit: { type: "string", description: "A commit hash, at least 7 characters." } },
      required: ["commit"],
    },
  },
];

export class ToolError extends Error {}

function cap(text: string): string {
  if (text.length <= TOOL_LIMITS.maxChars) return text;
  return `${text.slice(0, TOOL_LIMITS.maxChars)}\n[cut at ${TOOL_LIMITS.maxChars} characters; ask for less]`;
}

/** A path inside the copy, never `.git`, never a secret. Returns the absolute path. */
async function inside(repo: string, rel: string): Promise<string> {
  const clean = String(rel ?? "").replace(/\\/g, "/").replace(/^\.?\/+/, "").replace(/\/+$/, "");
  if (clean.split("/").some((p) => p === ".." || p.toLowerCase() === ".git")) throw new ToolError("that path is outside the repository");
  if (clean && isSecretPath(clean)) throw new ToolError("that file holds secrets and isn't shown");
  const root = await fs.realpath(repo);
  const abs = path.resolve(root, clean);
  const real = await fs.realpath(abs).catch(() => {
    throw new ToolError(`no such file or folder: ${clean || "."}`);
  });
  if (real !== root && !real.startsWith(root + path.sep)) throw new ToolError("that path is outside the repository");
  return real;
}

/** Run one tool. Errors come back as text the model can act on. */
export async function runTool(repo: string, name: string, args: Record<string, unknown>): Promise<string> {
  try {
    switch (name) {
      case "list":
        return cap(await list(repo, String(args.dir ?? "")));
      case "read":
        return cap(await read(repo, String(args.path ?? ""), num(args.from), num(args.to)));
      case "search":
        return cap(await search(repo, String(args.pattern ?? ""), args.glob ? String(args.glob) : undefined));
      case "history":
        return cap(await history(repo, String(args.path ?? "")));
      case "show":
        return cap(await show(repo, String(args.commit ?? "")));
      default:
        return `error: no tool called ${name}`;
    }
  } catch (err) {
    return `error: ${err instanceof ToolError ? err.message : "the tool failed"}`;
  }
}

function num(v: unknown): number | undefined {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? Math.floor(n) : undefined;
}

async function list(repo: string, dir: string): Promise<string> {
  const abs = await inside(repo, dir);
  const entries = await fs.readdir(abs, { withFileTypes: true }).catch(() => {
    throw new ToolError(`not a folder: ${dir}`);
  });
  const rel = (name: string) => (dir ? `${dir.replace(/\/+$/, "")}/${name}` : name);
  const dirs: string[] = [];
  const files: string[] = [];
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name === ".git") continue;
    if (e.isDirectory()) {
      const n = await fs.readdir(path.join(abs, e.name)).then((x) => x.length, () => 0);
      dirs.push(`${rel(e.name)}/ (${n} entries)`);
    } else if (e.isFile()) {
      if (isSecretPath(rel(e.name))) continue;
      const size = await fs.stat(path.join(abs, e.name)).then((s) => s.size, () => 0);
      files.push(`${rel(e.name)} (${size < 1024 ? `${size} B` : `${Math.round(size / 1024)} KB`})`);
    }
  }
  const all = [...dirs, ...files];
  const shown = all.slice(0, TOOL_LIMITS.listEntries);
  return (shown.join("\n") || "(empty)") + (all.length > shown.length ? `\n[${all.length - shown.length} more]` : "");
}

async function read(repo: string, rel: string, from?: number, to?: number): Promise<string> {
  const abs = await inside(repo, rel);
  const stat = await fs.stat(abs);
  if (!stat.isFile()) throw new ToolError(`not a file: ${rel}`);
  const buf = await fs.readFile(abs);
  if (buf.subarray(0, 8_000).includes(0)) throw new ToolError(`${rel} is a binary file`);
  const lines = redactSecrets(buf.toString("utf8")).text.split("\n");
  const start = Math.max(1, from ?? 1);
  const end = Math.min(lines.length, to ?? start + TOOL_LIMITS.maxLines - 1, start + TOOL_LIMITS.maxLines - 1);
  if (start > lines.length) throw new ToolError(`${rel} has ${lines.length} lines`);
  const width = String(end).length;
  const body = lines
    .slice(start - 1, end)
    .map((l, i) => `${String(start + i).padStart(width)}| ${l.length > 400 ? `${l.slice(0, 400)}…` : l}`)
    .join("\n");
  return `${rel} lines ${start}-${end} of ${lines.length}\n${body}`;
}

async function search(repo: string, pattern: string, glob?: string): Promise<string> {
  if (!pattern || pattern.length > 300) throw new ToolError("give a pattern of up to 300 characters");
  if (glob && (glob.length > 200 || glob.startsWith("-") || glob.includes(".."))) throw new ToolError("that file filter isn't usable");
  const args = ["grep", "-n", "-I", "-i", "-E", "--no-color", "-e", pattern, "--"];
  if (glob) args.push(`:(glob)${glob.includes("/") ? glob : `**/${glob}`}`);
  // git grep exits 1 when nothing matched.
  const out = await localGit(repo, args, 30_000, [0, 1]).catch(() => {
    throw new ToolError("that pattern couldn't be searched (check the regular expression)");
  });
  const hits: string[] = [];
  for (const line of out.split("\n")) {
    if (!line) continue;
    const file = line.slice(0, line.indexOf(":"));
    if (isSecretPath(file)) continue;
    const text = redactSecrets(line).text;
    hits.push(text.length > 300 ? `${text.slice(0, 300)}…` : text);
    if (hits.length >= TOOL_LIMITS.searchHits) {
      hits.push(`[more matches; narrow the pattern or the filter]`);
      break;
    }
  }
  return hits.join("\n") || "no matches";
}

async function history(repo: string, rel: string): Promise<string> {
  const target = rel ? path.relative(await fs.realpath(repo), await inside(repo, rel)).replace(/\\/g, "/") : "";
  const out = await localGit(repo, ["log", `-n${TOOL_LIMITS.historyCommits}`, "--format=%h %as %s", "--", target || "."]);
  return out.trim() || "no commits in the copied history";
}

async function show(repo: string, commit: string): Promise<string> {
  if (!/^[0-9a-f]{7,40}$/i.test(commit)) throw new ToolError("give a commit hash");
  const head = await localGit(repo, ["show", "--no-color", "--stat", "--format=%h %as %an%n%n%B", commit]).catch(() => {
    throw new ToolError(`no commit ${commit} in the copied history`);
  });
  const diff = await localGit(repo, ["show", "--no-color", "--format=", "--unified=2", commit]).catch(() => "");
  // The change, file by file, leaving out files that hold secrets.
  const parts = diff.split(/^(?=diff --git )/m).filter((p) => {
    const m = /^diff --git a\/(.+?) b\//.exec(p);
    return !m || !isSecretPath(m[1]!);
  });
  return redactSecrets(`${head.trim()}\n\n${parts.join("")}`).text;
}
