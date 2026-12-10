/**
 * Syntax colour for code the learner reads: lesson and chat code blocks, and
 * code inside the tutor's widgets.
 *
 * Small on purpose. Lessons are TypeScript, Angular templates, CSS and shell,
 * and what a reader needs is keywords, strings, comments, calls and types told
 * apart, not a grammar. A regex scanner does that in a few kilobytes with no
 * dependency, it runs on the server and in the browser alike, and widgets
 * reach it through the host bridge (`highlight` in 'host-bridge:tutor'), so a
 * widget's code is coloured exactly like the lesson's.
 *
 * Output is lines of [kind, text] pairs. `kind` maps to a `tk-<kind>` class:
 * the lesson sheet (player.css) and the widget sheet (lib/widgets/theme.ts)
 * both colour those from the app's palette, so light and dark both hold.
 */

/**
 * `note` is a comment that points at its own line (`// 👈 reads the value`):
 * a lesson's way of saying "this is the line that matters", drawn so it
 * stands out from ordinary comments.
 */
export type TokenKind = "kw" | "str" | "num" | "com" | "note" | "fn" | "type" | "op" | "tag" | "attr" | "";
export type CodeToken = [TokenKind, string];
export type CodeLine = CodeToken[];

type Family = "script" | "hash" | "markup" | "css" | "plain";

const FAMILY: Record<string, Family> = {
  ts: "script", typescript: "script", tsx: "script", js: "script", javascript: "script",
  jsx: "script", mjs: "script", cjs: "script", json: "script", jsonc: "script",
  java: "script", kotlin: "script", c: "script", cpp: "script", cs: "script",
  csharp: "script", go: "script", rust: "script", swift: "script", php: "script",
  dart: "script", scala: "script",
  py: "hash", python: "hash", sh: "hash", bash: "hash", shell: "hash", zsh: "hash",
  console: "hash", yaml: "hash", yml: "hash", toml: "hash", ruby: "hash", rb: "hash",
  dockerfile: "hash", docker: "hash", sql: "hash",
  html: "markup", xml: "markup", svg: "markup", vue: "markup", angular: "markup",
  "angular-html": "markup", svelte: "markup",
  css: "css", scss: "css", sass: "css", less: "css",
  text: "plain", txt: "plain", plain: "plain", plaintext: "plain", output: "plain",
  log: "plain", diff: "plain", md: "plain", markdown: "plain",
};

const KEYWORDS = new Set(
  (
    "abstract as async await break case catch class const constructor continue debugger declare " +
    "default delete do else enum export extends false finally for from function get if implements " +
    "import in infer instanceof interface is keyof let namespace new null of override private " +
    "protected public readonly return satisfies set static super switch this throw true try type " +
    "typeof undefined var void while with yield " +
    // The hash family's commonest, so Python and shell read too.
    "def elif lambda pass None True False and or not raise except fi then done esac echo export " +
    "select where insert update values into create table"
  ).split(" "),
);

type Rule = [TokenKind, RegExp];

const STRINGS: Rule[] = [
  ["str", /`(?:[^`\\]|\\[\s\S])*`?/y],
  ["str", /"(?:[^"\\\n]|\\.)*"?/y],
  ["str", /'(?:[^'\\\n]|\\.)*'?/y],
];
const NUMBER: Rule = ["num", /(?:0[xob][\da-f_]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?)n?\b/iy];
const OPERATOR: Rule = ["op", /=>|\?\?=?|\?\.|\.\.\.|[=!]==?|[<>]=?|&&|\|\||[+\-*/%]=?|[&|^~!?:]/y];

const RULES: Record<Exclude<Family, "plain">, Rule[]> = {
  script: [["com", /\/\/[^\n]*/y], ["com", /\/\*[\s\S]*?(?:\*\/|$)/y], ...STRINGS, ["fn", /@[A-Za-z_$][\w$]*/y], NUMBER, OPERATOR],
  hash: [["com", /#[^\n]*/y], ["com", /--[^\n]*/y], ...STRINGS, NUMBER, ["op", /\$\{?[\w@#?*]+\}?|[|&;<>]+/y]],
  markup: [
    ["com", /<!--[\s\S]*?(?:-->|$)/y],
    ["tag", /<\/?[A-Za-z][\w:-]*|\/?>/y],
    ["kw", /\{\{|\}\}|@(?:if|else|for|switch|case|defer|empty|let)\b/y],
    ["attr", /[\[(*#]{0,2}[A-Za-z_][\w:.-]*[\])]{0,2}(?==)/y],
    // Only attribute values: an apostrophe in text ("don't") is not a string.
    ["str", /(?<==)"[^"]*"?|(?<==)'[^']*'?/y],
  ],
  css: [
    ["com", /\/\*[\s\S]*?(?:\*\/|$)/y],
    ...STRINGS,
    ["kw", /@[\w-]+/y],
    ["attr", /--?[A-Za-z][\w-]*(?=\s*:)|[A-Za-z][\w-]*(?=\s*:[^:])/y],
    ["num", /#[\da-f]{3,8}\b|-?\d*\.?\d+(?:%|[a-z]+)?/iy],
  ],
};

const IDENT = /[A-Za-z_$][\w$]*/y;
const SPACE = /\s+/y;

function classifyIdent(word: string, rest: string, family: Family): TokenKind {
  if (family === "markup" || family === "css") return "";
  if (KEYWORDS.has(word)) return "kw";
  if (/^\s*\(/.test(rest)) return "fn";
  if (family === "script" && /^[A-Z][A-Za-z0-9]*$/.test(word) && /[a-z]/.test(word)) return "type";
  return "";
}

function familyOf(lang: string | undefined): Family {
  const key = (lang ?? "").trim().toLowerCase().split(/[\s{]/)[0] ?? "";
  if (!key) return "script";
  return FAMILY[key] ?? "script";
}

/** A comment that points back at its line: a hand, or an arrow at its start. */
const POINTS = /👈|^(?:\/\/|#|--|\/\*)\s*(?:←|<-(?!-))/u;

/** Flat tokens, adjacent plain text merged. */
function scan(code: string, family: Family): CodeToken[] {
  if (family === "plain") return [["", code]];
  const rules = RULES[family];
  const out: CodeToken[] = [];
  const push = (kind: TokenKind, text: string) => {
    const last = out[out.length - 1];
    if (last && last[0] === kind && kind === "") last[1] += text;
    else out.push([kind, text]);
  };
  let i = 0;
  scanning: while (i < code.length) {
    for (const [kind, re] of rules) {
      re.lastIndex = i;
      const m = re.exec(code);
      if (m && m[0].length > 0) {
        push(kind === "com" && POINTS.test(m[0]) ? "note" : kind, m[0]);
        i += m[0].length;
        continue scanning;
      }
    }
    IDENT.lastIndex = i;
    const word = IDENT.exec(code);
    if (word) {
      push(classifyIdent(word[0], code.slice(i + word[0].length, i + word[0].length + 3), family), word[0]);
      i += word[0].length;
      continue;
    }
    SPACE.lastIndex = i;
    const space = SPACE.exec(code);
    const text = space ? space[0] : code[i]!;
    push("", text);
    i += text.length;
  }
  return out;
}

/** The code as lines of [kind, text] tokens. A token spanning lines is split. */
export function highlightLines(code: string, lang?: string): CodeLine[] {
  const lines: CodeLine[] = [[]];
  for (const [kind, text] of scan(code.replace(/\r\n?/g, "\n"), familyOf(lang))) {
    const parts = text.split("\n");
    parts.forEach((part, n) => {
      if (n > 0) lines.push([]);
      if (part) lines[lines.length - 1]!.push([kind, part]);
    });
  }
  return lines;
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The code as escaped HTML, coloured with `tk-<kind>` spans. */
export function highlightHtml(code: string, lang?: string): string {
  return highlightLines(code, lang)
    .map((line) => line.map(([kind, text]) => (kind ? `<span class="tk-${kind}">${escape(text)}</span>` : escape(text))).join(""))
    .join("\n");
}
