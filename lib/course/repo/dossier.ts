import { promises as fs } from "node:fs";
import path from "node:path";
import { localGit } from "./git";
import { isSecretPath, redactSecrets } from "./secrets";

/**
 * The dossier: what the course knows about a repository, one section at a
 * time, every item backed by evidence the host has checked.
 *
 * Evidence is a quote with where it was found: a file and a line, or a
 * commit. The check is plain string matching against the copy, so a model
 * can't talk its way past it. Items whose evidence doesn't hold are dropped
 * and counted, never repaired.
 */

export type Evidence = { path?: string; line?: number; commit?: string; quote: string };

const EVIDENCE_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    properties: {
      path: { type: "string" },
      line: { type: "integer" },
      commit: { type: "string" },
      quote: { type: "string" },
    },
    required: ["quote"],
  },
};

const str = { type: "string" };
const obj = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({ type: "object", properties, required });
const list = (items: unknown) => ({ type: "array", items });

export type SectionId =
  | "domain"
  | "essentials"
  | "contents"
  | "architecture"
  | "trace"
  | "loop"
  | "conventions"
  | "decisions"
  | "people"
  | "landmarks";

export type Section = {
  id: SectionId;
  title: string;
  /** What to find out, for the explorer. The course goal is given alongside. */
  task: string;
  /** The JSON shape of this section in the explorer's answer. */
  schema: Record<string, unknown>;
  /** Explored for every course, whatever the goal. */
  always?: boolean;
  /** Only makes sense where there is code; skipped where there is none. */
  code?: boolean;
  /** For the choice: when this section serves a course. */
  serves?: string;
};

/**
 * What the explorer can find out. Nothing here assumes what the repository
 * holds or who the learners are: a repository can be an application, a
 * library, or a folder of repair manuals, and the creator's goal says what the
 * course is for. Three sections are always filled; the explorer fills the
 * others when the goal calls for them.
 */
export const SECTIONS: Section[] = [
  {
    id: "domain",
    title: "What it is about",
    always: true,
    task:
      "What is this repository about, and who is it written for? Which terms does it use that a learner must know, and what does each mean here? Start from the README and the main documents or names.",
    schema: obj({
      summary: str,
      audience: str,
      evidence: EVIDENCE_SCHEMA,
      glossary: list(obj({ term: str, meaning: str, evidence: EVIDENCE_SCHEMA })),
    }),
  },
  {
    id: "essentials",
    title: "What the goal needs",
    always: true,
    task:
      "What does the repository say that this course's goal needs most? The key facts, steps or procedures, rules, warnings, definitions and examples, each with where it is written. Keep to what the goal asks for.",
    schema: list(
      obj({
        kind: { type: "string", enum: ["fact", "procedure", "rule", "warning", "definition", "example"] },
        point: str,
        detail: str,
        evidence: EVIDENCE_SCHEMA,
      }),
    ),
  },
  {
    id: "contents",
    title: "How the material is organised",
    serves: "the repository is mostly documents, or the goal is about what it covers rather than how its code works",
    task: "How is the material organised: its main parts, where each lives, and what each covers? Which order should a learner read them in?",
    schema: obj({
      parts: list(obj({ name: str, path: str, covers: str, evidence: EVIDENCE_SCHEMA })),
      order: list(str),
    }),
  },
  {
    id: "architecture",
    title: "How it is built",
    code: true,
    serves: "the goal involves working on or understanding the code: its modules, how they depend on each other, its data model",
    task:
      "What are the main modules or layers, where does each live, and what does each do? How do they depend on each other? What is the data model (entities, tables, schemas) and where is it defined?",
    schema: obj({
      modules: list(obj({ name: str, path: str, purpose: str, evidence: EVIDENCE_SCHEMA })),
      links: list(obj({ from: str, to: str, how: str, evidence: EVIDENCE_SCHEMA })),
      data: list(obj({ entity: str, where: str, evidence: EVIDENCE_SCHEMA })),
    }),
  },
  {
    id: "trace",
    title: "One request, end to end",
    code: true,
    serves: "the goal involves understanding how the software behaves at run time",
    task:
      "Pick one typical request or user action (an HTTP route, a command, a UI action) and follow it through the code from where it enters to where it ends (storage, response, output). Each step is one place in the code.",
    schema: obj({
      request: str,
      steps: list(obj({ step: str, evidence: EVIDENCE_SCHEMA })),
    }),
  },
  {
    id: "loop",
    title: "How to run it",
    code: true,
    serves: "the learners will install, run, test or build the software themselves",
    task:
      "How does someone install dependencies, run it locally, run the tests, lint, build and release, as the repository itself says (scripts, Makefile, README, CI)? Only commands the repository states.",
    schema: list(
      obj({
        task: { type: "string", enum: ["install", "run", "test", "lint", "build", "debug", "release"] },
        how: str,
        evidence: EVIDENCE_SCHEMA,
      }),
    ),
  },
  {
    id: "conventions",
    title: "How the work is done here",
    serves: "the learners will contribute to the repository and must follow its rules",
    task:
      "Which conventions does the repository follow (in code: translations, error handling, logging, configuration, tests, naming, layout; in any repository: writing style, structure, commits, reviews)? For each, the rule and where it is seen; prefer a real commit that applies it.",
    schema: list(
      obj({
        topic: { type: "string", enum: ["i18n", "errors", "logging", "config", "testing", "naming", "layout", "writing", "commits", "review", "other"] },
        rule: str,
        evidence: EVIDENCE_SCHEMA,
      }),
    ),
  },
  {
    id: "decisions",
    title: "Why it is like this",
    serves: "the goal involves understanding why things were chosen or built this way",
    task:
      "Which important decisions shaped this repository (a tool, a structure, a method, a migration)? Look in decision records, documents and commit messages. Mark each documented (written down somewhere) or inferred (your reading); ask about an inferred one in questions.",
    schema: list(
      obj(
        {
          title: str,
          choice: str,
          why: str,
          alternatives: str,
          provenance: { type: "string", enum: ["documented", "inferred"] },
          evidence: EVIDENCE_SCHEMA,
        },
        ["title", "choice", "why", "provenance", "evidence"],
      ),
    ),
  },
  {
    id: "people",
    title: "Who to ask",
    serves: "the learners are joining the people who maintain the repository",
    task:
      "Who owns which part (CODEOWNERS, MAINTAINERS, authors), and how does work flow (contribution rules, branches, reviews, where to ask)? Only what the repository states.",
    schema: obj({
      owners: list(obj({ area: str, who: str, evidence: EVIDENCE_SCHEMA })),
      process: list(obj({ rule: str, evidence: EVIDENCE_SCHEMA })),
    }),
  },
  {
    id: "landmarks",
    title: "Files to read first",
    always: true,
    task: "Which files (up to twenty) should a learner read first for this course's goal, and why each?",
    schema: list(obj({ path: str, why: str })),
  },
];

/**
 * The shape of the explorer's final answer: one property per section, each
 * described by its task (the agent reads the descriptions), plus the open
 * questions. `only` narrows it to some sections, all of them then required.
 */
export function dossierSchema(only?: SectionId[]): Record<string, unknown> {
  const picked = SECTIONS.filter((x) => !only || only.includes(x.id));
  const properties: Record<string, unknown> = {};
  for (const x of picked) {
    const when = x.always || only ? "Always fill it." : `Fill it when ${x.serves}${x.code ? ", and only if there is code" : ""}; otherwise leave it out.`;
    properties[x.id] = { ...x.schema, description: `${x.title}. ${x.task} ${when}` };
  }
  properties.questions = {
    type: "array",
    items: { type: "string" },
    description: "What you couldn't find out, for someone who knows the repository to answer.",
  };
  return {
    type: "object",
    properties,
    required: [...picked.filter((x) => x.always || only).map((x) => x.id), "questions"],
  };
}

export type Dossier = {
  commit: string;
  /** The creator's goal the explorer worked to. */
  goal: string;
  /** The sections the explorer filled. */
  picked: SectionId[];
  /** A section is a list of items, or an object of lists and text (domain, contents, architecture, trace, people). */
  sections: Partial<Record<SectionId, Record<string, unknown> | unknown[]>>;
  questions: string[];
  checked: { kept: number; dropped: number; examples: string[] };
};

// --- The check ----------------------------------------------------------------

const squash = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Lines read once per file per check. */
type Cache = Map<string, string[] | null>;

async function fileLines(repo: string, rel: string, cache: Cache): Promise<string[] | null> {
  if (cache.has(rel)) return cache.get(rel)!;
  let lines: string[] | null = null;
  const clean = rel.replace(/\\/g, "/").replace(/^\.?\/+/, "");
  if (clean && !isSecretPath(clean) && !clean.split("/").some((p) => p === ".." || p === ".git")) {
    const root = await fs.realpath(repo);
    const abs = await fs.realpath(path.resolve(root, clean)).catch(() => null);
    if (abs && abs.startsWith(root + path.sep)) {
      // Checked against what the model saw: the redacted text.
      lines = await fs.readFile(abs, "utf8").then((t) => redactSecrets(t).text.split("\n"), () => null);
    }
  }
  cache.set(rel, lines);
  return lines;
}

/** A file of the copy as the tools show it (secrets redacted), or null if it can't be read. */
export async function repoFileText(repo: string, rel: string): Promise<string | null> {
  return (await fileLines(repo, rel, new Map()))?.join("\n") ?? null;
}

/** True when the quote is really there: on the line given (give or take three), or in the commit's message. */
export async function checkEvidence(repo: string, ev: Evidence, cache: Cache = new Map()): Promise<boolean> {
  const quote = squash(String(ev.quote ?? ""));
  if (quote.length < 3 || quote.length > 400) return false;
  if (ev.commit) {
    if (!/^[0-9a-f]{7,40}$/i.test(ev.commit)) return false;
    const msg = await localGit(repo, ["log", "-1", "--format=%B", ev.commit, "--"]).catch(() => null);
    return msg !== null && squash(msg).includes(quote);
  }
  if (!ev.path) return false;
  const lines = await fileLines(repo, ev.path, cache);
  if (!lines) return false;
  const at = Number.isInteger(ev.line) ? (ev.line as number) : null;
  // Without a line, anywhere in the file; with one, close to it.
  const from = at === null ? 0 : Math.max(0, at - 4);
  const to = at === null ? lines.length : Math.min(lines.length, at + 3);
  return squash(lines.slice(from, to).join("\n")).includes(quote);
}

/**
 * Keep only what holds. An object with `evidence` keeps the evidence that
 * checks out and is dropped if none does; a landmark is kept only if its file
 * exists. Returns the section with drops counted.
 */
export async function checkSection(
  repo: string,
  value: unknown,
  tally: Dossier["checked"],
  cache: Cache = new Map(),
): Promise<unknown> {
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      const kept = await checkSection(repo, item, tally, cache);
      if (kept !== undefined) out.push(kept);
    }
    return out;
  }
  if (!value || typeof value !== "object") return value;
  const o = value as Record<string, unknown>;

  if (Array.isArray(o.evidence)) {
    const good: Evidence[] = [];
    for (const ev of o.evidence as Evidence[]) {
      if (ev && typeof ev === "object" && (await checkEvidence(repo, ev, cache))) good.push(ev);
    }
    if (!good.length) {
      tally.dropped++;
      if (tally.examples.length < 12) tally.examples.push(describe(o));
      return undefined;
    }
    tally.kept++;
    const rest: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) {
      if (k !== "evidence") rest[k] = await checkSection(repo, v, tally, cache);
    }
    return { ...rest, evidence: good };
  }

  // A landmark: a path and a reason, no quote to check; the file must exist.
  if (typeof o.path === "string" && typeof o.why === "string" && !("evidence" in o)) {
    const lines = await fileLines(repo, o.path, cache);
    if (!lines) {
      tally.dropped++;
      if (tally.examples.length < 12) tally.examples.push(`landmark ${o.path}`);
      return undefined;
    }
    tally.kept++;
    return o;
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    const kept = await checkSection(repo, v, tally, cache);
    if (kept !== undefined) out[k] = kept;
  }
  return out;
}

function describe(o: Record<string, unknown>): string {
  const label = ["title", "term", "name", "rule", "step", "task", "entity", "area"].map((k) => o[k]).find((v) => typeof v === "string");
  return String(label ?? JSON.stringify(o).slice(0, 80)).slice(0, 100);
}
