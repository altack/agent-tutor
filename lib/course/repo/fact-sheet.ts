import type { BuilderSource } from "../builder";
import { SECTIONS, type Dossier, type Evidence } from "./dossier";

/**
 * The dossier as a source the builder reads like any other: the planner, the
 * writers and the review get the checked facts with their citations, never
 * the raw files. Its uri is the repository's, so a lesson's sources name the
 * repository.
 */
export function factSheetSource(dossier: Dossier, repo: { uri: string; title: string }): BuilderSource {
  const at = dossier.commit ? ` at commit ${dossier.commit.slice(0, 12)}` : "";
  const lines = [
    `# Fact sheet: ${repo.title}`,
    "",
    `What was found in the repository${at} for this goal: "${dossier.goal}".`,
    "Every item's evidence was checked: each quote is really at that file and line, or in that commit's message.",
  ];
  for (const s of SECTIONS) {
    const value = dossier.sections[s.id];
    if (value === undefined) continue;
    lines.push("", `## ${s.title}`, "");
    if (Array.isArray(value)) lines.push(...items(value));
    else {
      for (const [key, v] of Object.entries(value)) {
        if (key === "evidence") lines.push(...evidence(v));
        else if (typeof v === "string") lines.push(`**${label(key)}:** ${v}`);
        else if (Array.isArray(v) && v.length) lines.push("", `### ${label(key)}`, "", ...items(v));
      }
    }
  }
  if (dossier.questions.length) {
    lines.push("", "## Not found in the repository", "", ...dossier.questions.map((q) => `- ${q}`));
  }
  return { uri: repo.uri, title: `Fact sheet: ${repo.title}`, text: lines.join("\n") + "\n" };
}

/** The field that names an item, in the order the sections use them. */
const NAMES = ["point", "title", "name", "term", "rule", "step", "area", "entity", "task", "path"];
/** Short labels shown beside the name: what kind of item it is. */
const TAGS = ["kind", "topic", "provenance"];
/** Fields that read as plain text after the name. */
const PLAIN = ["detail", "why", "meaning", "how"];

function items(list: unknown[]): string[] {
  const out: string[] = [];
  for (const it of list) {
    if (typeof it === "string") {
      out.push(`- ${it}`);
      continue;
    }
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    const name = NAMES.find((k) => typeof o[k] === "string" && o[k]);
    const tags = TAGS.filter((k) => typeof o[k] === "string" && o[k]).map((k) => o[k]);
    const rest = Object.entries(o)
      .filter(([k, v]) => k !== name && k !== "evidence" && !TAGS.includes(k) && typeof v === "string" && v)
      .map(([k, v]) => (PLAIN.includes(k) ? String(v) : `${label(k)}: ${v}`));
    const head = name ? `**${name === "path" ? `\`${o.path}\`` : o[name]}**${tags.length ? ` (${tags.join(", ")})` : ""}` : "";
    out.push(`- ${[head, rest.join("; ")].filter(Boolean).join(": ")}`);
    out.push(...evidence(o.evidence).map((l) => `  ${l}`));
  }
  return out;
}

function evidence(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return (value as Evidence[]).map((e) =>
    e.commit ? `- commit ${e.commit}: "${e.quote}"` : `- ${e.path}${e.line ? `:${e.line}` : ""}: "${e.quote}"`,
  );
}

const label = (key: string) => key.charAt(0).toUpperCase() + key.slice(1);
