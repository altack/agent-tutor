import { promises as fs } from "node:fs";
import path from "node:path";
import { localGit } from "./git";
import { isSecretPath } from "./secrets";

/**
 * The facts the explorer starts from, gathered without a model: what is in the
 * repository, where its docs, manifests, tests, CI and translations are, and
 * what its recent history looks like. Cheap and certain, so the model spends
 * its time reading code rather than finding it.
 */

export const SURVEY_LIMITS = {
  /** Files looked at; the rest are counted only. */
  maxFiles: 20_000,
  /** Lines of the tree outline. */
  treeLines: 160,
  commits: 50,
};

/** Folders that are built, vendored or installed, never written by the team. */
const SKIP_DIRS = new Set([
  ".git", "node_modules", "vendor", "dist", "build", "out", ".next", ".nuxt", "target", "bin", "obj",
  "__pycache__", ".venv", "venv", ".tox", ".gradle", ".idea", ".vscode", "coverage", ".cache", ".turbo",
  "Pods", "DerivedData", ".terraform",
]);

const LANGUAGES: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript", js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", rb: "Ruby", go: "Go", rs: "Rust", java: "Java", kt: "Kotlin", kts: "Kotlin", scala: "Scala",
  cs: "C#", fs: "F#", vb: "Visual Basic", cpp: "C++", cc: "C++", cxx: "C++", hpp: "C++", h: "C/C++ header", c: "C",
  swift: "Swift", m: "Objective-C", php: "PHP", dart: "Dart", ex: "Elixir", exs: "Elixir", erl: "Erlang",
  clj: "Clojure", hs: "Haskell", lua: "Lua", r: "R", jl: "Julia", sql: "SQL", sh: "Shell", ps1: "PowerShell",
  html: "HTML", css: "CSS", scss: "SCSS", less: "Less", vue: "Vue", svelte: "Svelte", tf: "Terraform",
  yml: "YAML", yaml: "YAML", json: "JSON", xml: "XML", md: "Markdown", mdx: "Markdown", rst: "reStructuredText",
  adoc: "AsciiDoc", txt: "Text", pdf: "PDF", docx: "Word", odt: "OpenDocument", tex: "LaTeX",
};

/** Kinds that are writing or data, not code. */
const NOT_CODE = new Set(["Markdown", "reStructuredText", "AsciiDoc", "Text", "PDF", "Word", "OpenDocument", "LaTeX", "YAML", "JSON", "XML"]);

/** Files of a programming language: whether the code-only sections make sense. */
export function codeFiles(s: Pick<Survey, "languages">): number {
  return s.languages.filter((l) => !NOT_CODE.has(l.name)).reduce((n, l) => n + l.files, 0);
}

/** Which manifests say how a project is built and run. */
const MANIFESTS: Record<string, string> = {
  "package.json": "npm", "pnpm-workspace.yaml": "pnpm", "pyproject.toml": "Python", "requirements.txt": "pip",
  "setup.py": "Python", "Pipfile": "Pipenv", "go.mod": "Go", "Cargo.toml": "Cargo", "pom.xml": "Maven",
  "build.gradle": "Gradle", "build.gradle.kts": "Gradle", "Gemfile": "Bundler", "composer.json": "Composer",
  "Makefile": "Make", "Dockerfile": "Docker", "docker-compose.yml": "Compose", "compose.yaml": "Compose",
  "angular.json": "Angular", "nx.json": "Nx", "turbo.json": "Turborepo", "mix.exs": "Mix", "pubspec.yaml": "Dart",
};

export type Survey = {
  /** The folder the course is about, relative to the repository ("" for all of it). */
  root: string;
  files: number;
  bytes: number;
  /** Files past the survey's limit, counted but not classified. */
  notSurveyed: number;
  languages: { name: string; files: number }[];
  /** Folders to three levels, with file counts. */
  tree: string[];
  manifests: { path: string; kind: string; name?: string; scripts?: Record<string, string>; dependencies?: string[] }[];
  docs: string[];
  adrs: string[];
  ownership: string[];
  ci: string[];
  i18n: string[];
  tests: { files: number; folders: string[] };
  diagrams: string[];
  entryPoints: string[];
  /** Files left out because they hold secrets. */
  hidden: number;
  history: {
    commits: { sha: string; date: string; subject: string }[];
    /** Changed most often in those commits. */
    hot: { path: string; changes: number }[];
    /** Subjects that read like a decision. */
    decisions: { sha: string; subject: string }[];
  };
};

type FileInfo = { rel: string; size: number };

/** Every file under `dir` (relative to `repo`), skipping built and vendored folders. */
async function walk(repo: string, dir: string, out: FileInfo[], limit: number): Promise<number> {
  let skipped = 0;
  const entries = await fs.readdir(path.join(repo, dir), { withFileTypes: true }).catch(() => []);
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      skipped += await walk(repo, rel, out, limit);
    } else if (e.isFile()) {
      if (out.length >= limit) {
        skipped++;
        continue;
      }
      const size = await fs.stat(path.join(repo, rel)).then((s) => s.size, () => 0);
      out.push({ rel, size });
    }
  }
  return skipped;
}

const DECISION = /\b(migrat\w*|replac\w*|switch(ed)? (to|from)|instead of|because|deprecat\w*|introduc\w*|adopt\w*|move[ds]? (to|from)|drop(ped)?|rewr(i|o)te|refactor\w* .* to|in favou?r of|ADR)\b/i;

export async function surveyRepo(repo: string, subPath?: string): Promise<Survey> {
  const root = subPath ?? "";
  const all: FileInfo[] = [];
  const notSurveyed = await walk(repo, root, all, SURVEY_LIMITS.maxFiles);
  // The top of the repository too, when the course is about one folder: its
  // README and CONTRIBUTING still apply.
  if (root) {
    for (const e of await fs.readdir(repo, { withFileTypes: true }).catch(() => [])) {
      if (e.isFile()) all.push({ rel: e.name, size: await fs.stat(path.join(repo, e.name)).then((s) => s.size, () => 0) });
    }
  }

  const hidden = all.filter((f) => isSecretPath(f.rel)).length;
  const files = all.filter((f) => !isSecretPath(f.rel));

  const langCount = new Map<string, number>();
  for (const f of files) {
    const ext = f.rel.slice(f.rel.lastIndexOf(".") + 1).toLowerCase();
    const lang = f.rel.includes(".") ? LANGUAGES[ext] : undefined;
    if (lang) langCount.set(lang, (langCount.get(lang) ?? 0) + 1);
  }

  const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);
  const lower = (p: string) => p.toLowerCase();

  const manifests: Survey["manifests"] = [];
  for (const f of files) {
    const kind = MANIFESTS[base(f.rel)] ?? (/\.(csproj|fsproj|sln)$/i.test(f.rel) ? ".NET" : undefined);
    if (!kind || manifests.length >= 40) continue;
    const entry: Survey["manifests"][number] = { path: f.rel, kind };
    if (base(f.rel) === "package.json" && f.size < 200_000) {
      try {
        const pkg = JSON.parse(await fs.readFile(path.join(repo, f.rel), "utf8")) as {
          name?: string;
          scripts?: Record<string, string>;
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        entry.name = pkg.name;
        if (pkg.scripts) entry.scripts = Object.fromEntries(Object.entries(pkg.scripts).slice(0, 30));
        entry.dependencies = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})].slice(0, 60);
      } catch {
        /* a broken manifest is still a manifest */
      }
    }
    manifests.push(entry);
  }

  const docs = files
    .filter((f) => /^(readme|contributing|changelog|architecture|development|onboarding|setup|install)(\.[a-z]+)?$/i.test(base(f.rel)) || /(^|\/)docs?\/.*\.(md|mdx|rst|adoc|txt)$/i.test(f.rel))
    .map((f) => f.rel)
    .slice(0, 80);
  const adrs = files
    .filter((f) => /(^|\/)(adr|adrs|decisions|architecture\/decisions)\/[^/]+\.(md|mdx|rst|adoc)$/i.test(f.rel))
    .map((f) => f.rel)
    .slice(0, 60);
  const ownership = files.filter((f) => /^(CODEOWNERS|OWNERS|MAINTAINERS(\.md)?)$/i.test(base(f.rel))).map((f) => f.rel);
  const ci = files
    .filter((f) => /^\.github\/workflows\/.+\.ya?ml$/i.test(f.rel) || /(^|\/)(\.gitlab-ci\.yml|azure-pipelines\.ya?ml|Jenkinsfile|\.circleci\/config\.yml|bitbucket-pipelines\.yml)$/i.test(f.rel))
    .map((f) => f.rel);
  const i18n = files
    .filter((f) => /(^|\/)(locales?|i18n|l10n|translations?|lang)\//i.test(f.rel) || /\.(po|pot|xlf|xliff|arb|resx)$/i.test(f.rel) || /(^|\/)messages\.[a-z-]+\.json$/i.test(f.rel))
    .map((f) => f.rel)
    .slice(0, 40);
  const testFiles = files.filter((f) => /(^|\/)(tests?|__tests__|spec|specs|e2e)\//i.test(f.rel) || /[._-](test|spec)\.[a-z]+$/i.test(f.rel) || /^test_.*\.py$/i.test(base(f.rel)));
  const testFolders = [...new Set(testFiles.map((f) => f.rel.split("/").slice(0, -1).join("/") || "."))].slice(0, 20);
  const diagrams = files.filter((f) => /\.(drawio|puml|plantuml|mmd|mermaid|excalidraw)$/i.test(f.rel) || (/\.(png|svg)$/i.test(f.rel) && /(^|\/)(docs?|diagrams?|architecture|images?)\//i.test(f.rel))).map((f) => f.rel).slice(0, 40);
  const entryPoints = files
    .filter((f) => {
      const depth = f.rel.split("/").length - (root ? root.split("/").length : 0);
      return depth <= 3 && /^(main|index|app|server|program|startup|manage|cli|__main__)\.[a-z]+$/i.test(base(f.rel)) && !/\.(md|json|html|css)$/i.test(f.rel);
    })
    .map((f) => f.rel)
    .slice(0, 20);

  // Folders to three levels below the root, each with its file count.
  const counts = new Map<string, number>();
  for (const f of files) {
    if (root && !f.rel.startsWith(`${root}/`)) continue;
    const parts = f.rel.slice(root ? root.length + 1 : 0).split("/").slice(0, -1);
    for (let d = 1; d <= Math.min(3, parts.length); d++) {
      const key = parts.slice(0, d).join("/");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const tree = [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dir, n]) => `${"  ".repeat(dir.split("/").length - 1)}${dir.slice(dir.lastIndexOf("/") + 1)}/ (${n})`)
    .slice(0, SURVEY_LIMITS.treeLines);

  return {
    root,
    files: files.length,
    bytes: files.reduce((s, f) => s + f.size, 0),
    notSurveyed,
    languages: [...langCount.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, files: n })),
    tree,
    manifests,
    docs,
    adrs,
    ownership,
    ci,
    i18n,
    tests: { files: testFiles.length, folders: testFolders },
    diagrams,
    entryPoints,
    hidden,
    history: await history(repo, root),
  };
}

async function history(repo: string, root: string): Promise<Survey["history"]> {
  const scope = root ? ["--", root] : [];
  const log = await localGit(repo, ["log", `-n${SURVEY_LIMITS.commits}`, "--format=%H%x09%as%x09%s", ...scope]).catch(() => "");
  const commits = log
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [sha = "", date = "", ...rest] = l.split("\t");
      return { sha: sha.slice(0, 12), date, subject: rest.join("\t").slice(0, 200) };
    });
  const names = await localGit(repo, ["log", `-n${SURVEY_LIMITS.commits}`, "--name-only", "--format=", ...scope]).catch(() => "");
  const changes = new Map<string, number>();
  for (const p of names.split("\n").filter(Boolean)) {
    if (isSecretPath(p)) continue;
    changes.set(p, (changes.get(p) ?? 0) + 1);
  }
  const hot = [...changes.entries()]
    .filter(([, n]) => n > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 25)
    .map(([p, n]) => ({ path: p, changes: n }));
  return { commits, hot, decisions: commits.filter((c) => DECISION.test(c.subject)).map(({ sha, subject }) => ({ sha, subject })) };
}
