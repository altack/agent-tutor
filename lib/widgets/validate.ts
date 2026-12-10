/**
 * What a widget's source must satisfy before a learner's browser mounts it.
 *
 * Shared by the recipe tests and the builder's widget pass: the recipes are
 * what the tutor copies, and builder widgets ship frozen in a course, so a
 * mistake in either reaches a learner as a broken island rather than as a
 * failed build. Mounting needs QuickJS and a browser; this proves the surface:
 * nothing reaches for what the runtime lacks, and every class it names is one
 * the base sheet draws.
 */
import { WIDGET_BASE_CSS } from "./theme";

/** Exactly what `@arrow-js/sandbox`'s in-VM core re-exports. No `computed`. */
export const RUNTIME_EXPORTS = new Set([
  "component",
  "html",
  "nextTick",
  "onCleanup",
  "pick",
  "reactive",
  "svg",
  "watch",
]);

/** What `arrow-island.tsx` hands the VM as `host-bridge:tutor`. */
export const BRIDGE_EXPORTS = new Set(["getContext", "highlight"]);

/** Largest widget source a course ships. The recipes run 2-5k. */
export const MAX_WIDGET_CHARS = 16_000;

/**
 * The classes a source names: the static words of its class attributes, the
 * literals inside their expressions, the literals in the helpers that compute
 * a class (look, dot, *Class), and hues named in its data.
 */
export function classTokens(source: string): string[] {
  const out = new Set<string>();
  const words = (text: string) => text.split(/\s+/).filter((w) => /^[a-z][\w-]*$/.test(w));
  // Only literals that are the value: returned, or a branch of a ternary.
  // `state.which === 'after'` compares; it names no class.
  const literals = (text: string) =>
    [...text.matchAll(/(?:return|\?|:|=>\s*\(?)\s*(?:'([^']*)'|`([^`$]*))/g)].flatMap((m) => words(m[1] ?? m[2] ?? ""));
  const expr = /\$\{(?:[^{}]|\{[^{}]*\})*\}/g;
  for (const m of source.matchAll(/class="((?:[^"$]|\$\{(?:[^{}]|\{[^{}]*\})*\})*)"/g)) {
    const value = m[1]!;
    for (const w of words(value.replace(expr, " "))) out.add(w);
    for (const e of value.match(expr) ?? []) for (const w of literals(e)) out.add(w);
  }
  for (const m of source.matchAll(/function (?:look|dot|\w+Class)\([^)]*\) \{([\s\S]*?)\n\}/g)) {
    for (const w of literals(m[1]!)) out.add(w);
  }
  for (const m of source.matchAll(/hue: '([^']+)'/g)) out.add(m[1]!);
  return [...out];
}

/** Whether the base sheet draws `.name`. */
export function baseSheetHas(name: string): boolean {
  return new RegExp(`\\.${name.replace(/[^\w-]/g, "")}(?![\\w-])`).test(WIDGET_BASE_CSS);
}

/**
 * Every rule a widget breaks, as sentences a model can act on. Empty when it
 * breaks none. `strict` adds the rules for widgets that ship in a course: no
 * styling of their own, a size cap, and nothing in the class list the base
 * sheet does not draw.
 */
export function widgetProblems(source: string, opts: { strict?: boolean } = {}): string[] {
  const problems: string[] = [];
  const imports = [...source.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g)];
  if (imports.length === 0) problems.push("it imports nothing: import { html, reactive } from '@arrow-js/core'");
  for (const [, names, from] of imports) {
    const list = names!.split(",").map((n) => n.trim().split(/\s+as\s+/)[0]!).filter(Boolean);
    if (from === "host-bridge:tutor") {
      for (const n of list) if (!BRIDGE_EXPORTS.has(n)) problems.push(`'host-bridge:tutor' has no ${n}; it offers getContext and highlight`);
    } else if (from === "@arrow-js/core") {
      for (const n of list) if (!RUNTIME_EXPORTS.has(n)) problems.push(`${n} is not in the VM's @arrow-js/core (it has ${[...RUNTIME_EXPORTS].join(", ")})`);
    } else {
      problems.push(`it imports '${from}'; only '@arrow-js/core' and 'host-bridge:tutor' exist in the VM`);
    }
  }
  if (/^\s*import\s+(?!\{)[^\n]*from/m.test(source) || /^\s*import\s*\*/m.test(source)) {
    problems.push("only named imports work: import { html } from '@arrow-js/core'");
  }
  if (/\bcomputed\s*\(/.test(source)) problems.push("computed() does not exist here; derive with a plain function called from the template");
  if (/\.key\s*\(/.test(source)) problems.push(".key() does not exist on templates in this runtime");
  if (/import[^\n]*\boutput\b/.test(source)) problems.push("output is a VM global; do not import it");
  if (!/\boutput\s*\(/.test(source)) problems.push("it never calls output(): a check must report the learner's answer");
  if (!/export default html`/.test(source)) problems.push("it must end in export default html`...`");
  if (/aria-[a-z]+="\$\{\s*\(\)\s*=>(?!\s*String\()/.test(source)) {
    problems.push('aria state must be a string: aria-checked="${() => String(on())}", never a bare boolean');
  }
  if (/\bfetch\s*\(|XMLHttpRequest|WebSocket|\beval\s*\(|new Function\b/.test(source)) {
    problems.push("no network and no eval: the widget gets everything it needs from its own source");
  }
  if (opts.strict) {
    if (source.length > MAX_WIDGET_CHARS) problems.push(`it is ${source.length} characters; keep it under ${MAX_WIDGET_CHARS}`);
    if (/<style\b/i.test(source)) problems.push("no <style>: the base sheet draws everything, and it follows the learner's theme");
    if (/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/.test(source)) {
      problems.push("no literal colours: use the base sheet's classes (hue-*, tk-*, ok, bad) so both themes work");
    }
    const style = [...source.matchAll(/style="([^"]*)"/g)].map((m) => m[1]!);
    for (const s of style) {
      if (!/^\s*(?:--[\w-]+|width|height|left|top|transform)\s*:/.test(s)) {
        problems.push(`inline style "${s.slice(0, 40)}" goes beyond a size or position: use classes`);
        break;
      }
    }
    const unknown = classTokens(source).filter((t) => !baseSheetHas(t));
    if (unknown.length) problems.push(`these classes are not in the base sheet: ${unknown.slice(0, 12).join(", ")}`);
  }
  return problems;
}

/**
 * TypeScript the VM can compile, checked by parsing it. esbuild is a build
 * tool, so a deployment without it skips this check rather than failing.
 */
export async function widgetSyntaxError(source: string): Promise<string | null> {
  let transform: typeof import("esbuild").transform;
  try {
    ({ transform } = await import("esbuild"));
  } catch {
    return null;
  }
  try {
    await transform(source, { loader: "ts", format: "esm", target: "es2022" });
    return null;
  } catch (err) {
    const e = err as { errors?: { text: string; location?: { line: number; column: number } | null }[] };
    const first = e.errors?.[0];
    return first ? `${first.text}${first.location ? ` (line ${first.location.line})` : ""}` : String(err);
  }
}
