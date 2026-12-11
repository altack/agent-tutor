/**
 * The markdown dialect of lessons and chat: plain markdown, coloured code, and
 * a handful of lesson blocks that turn a page of prose into something a
 * learner can scan.
 *
 *   > [!TIP] Optional title         a callout: NOTE, TIP, IMPORTANT, WARNING,
 *   > One or two sentences.         CAUTION (drawn as Note, Tip, Key idea,
 *                                   Watch out, Careful)
 *
 *   :::cards                        2-4 small cards side by side, one per
 *   ### Title                       ### heading
 *   text
 *   :::
 *
 *   :::steps                        numbered steps: an ordered list, or one
 *   1. Do this                      step per ### heading
 *   :::
 *
 *   :::tabs                         tabs, one per ### heading: before/after,
 *   ### Before                      two versions of the same code
 *   ```ts ...```
 *   :::
 *
 *   :::recap Optional title         the closing "what you can do now" list
 *   - one thing
 *   :::
 *
 *   :::widget <id>                  where a course widget mounts (the
 *   :::                             builder writes these, never the writer)
 *
 *   :::figure <id>                  a picture from the sources, with its
 *   The caption.                    caption; the reader mounts the image
 *   :::
 *
 * Every block renders as exactly ONE top-level element. The narration's block
 * numbers and the slide boundaries both count top-level elements of the
 * rendered prose, and both count them through this one instance
 * (`lessonMarked`), so a lesson block can never shift a highlight onto the
 * wrong paragraph.
 *
 * Client-safe: no Node imports. The output still goes through the sanitizer
 * in components/markdown.tsx; nothing here emits script, style or handlers.
 */
import { Marked, type Token, type Tokens, type TokenizerAndRendererExtension } from "marked";
import { highlightHtml } from "@/lib/code/highlight";

export const CALLOUT_TITLES = {
  NOTE: "Note",
  TIP: "Tip",
  IMPORTANT: "Key idea",
  WARNING: "Watch out",
  CAUTION: "Careful",
} as const;
export type CalloutKind = keyof typeof CALLOUT_TITLES;

export const DIRECTIVES = ["cards", "steps", "tabs", "recap", "widget", "figure"] as const;
export type DirectiveName = (typeof DIRECTIVES)[number];

export interface CalloutToken {
  type: "callout";
  raw: string;
  kind: CalloutKind;
  title: string;
  tokens: Token[];
}

export interface DirectiveToken {
  type: "directive";
  raw: string;
  name: DirectiveName;
  /** The rest of the opening line: a widget's id, a recap's title. */
  arg: string;
  tokens: Token[];
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A widget id as it may appear in an attribute. */
export const WIDGET_ID = /^[A-Za-z0-9][\w-]{0,79}$/;

const CALLOUT = /^ {0,3}> ?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*([^\n]*)(?:\n|$)((?: {0,3}>[^\n]*(?:\n|$))*)/i;
// The body is optional and lazy (`??`): an empty block closes on the very next
// line, rather than reaching past it to the next block's closing fence.
const DIRECTIVE = /^:::[ \t]*([a-z]+)[ \t]*([^\n]*)\n(?:([\s\S]*?)\n)??:::[ \t]*(?:\n+|$)/;

const callout: TokenizerAndRendererExtension = {
  name: "callout",
  level: "block",
  start: (src) => src.match(/^ {0,3}> ?\[!/m)?.index,
  tokenizer(src) {
    const m = CALLOUT.exec(src);
    if (!m) return undefined;
    const kind = m[1]!.toUpperCase() as CalloutKind;
    const body = (m[3] ?? "").replace(/^ {0,3}> ?/gm, "");
    const token: CalloutToken = {
      type: "callout",
      raw: m[0],
      kind,
      title: m[2]!.trim() || CALLOUT_TITLES[kind],
      tokens: [],
    };
    this.lexer.blockTokens(body, token.tokens);
    return token as unknown as Tokens.Generic;
  },
  renderer(t) {
    const token = t as unknown as CalloutToken;
    return (
      `<div class="md-callout md-callout-${token.kind.toLowerCase()}" role="note">` +
      `<p class="md-callout-title">${escapeHtml(token.title)}</p>` +
      `${this.parser.parse(token.tokens)}</div>\n`
    );
  },
};

/** The tokens of a directive body, cut at each heading into titled sections. */
function sections(tokens: Token[]): { intro: Token[]; parts: { title: Tokens.Heading; body: Token[] }[] } {
  const intro: Token[] = [];
  const parts: { title: Tokens.Heading; body: Token[] }[] = [];
  for (const t of tokens) {
    if (t.type === "heading") parts.push({ title: t as Tokens.Heading, body: [] });
    else if (parts.length) parts.at(-1)!.body.push(t);
    else intro.push(t);
  }
  return { intro, parts };
}

const directive: TokenizerAndRendererExtension = {
  name: "directive",
  level: "block",
  start: (src) => src.match(/^:::/m)?.index,
  tokenizer(src) {
    const m = DIRECTIVE.exec(src);
    if (!m || !(DIRECTIVES as readonly string[]).includes(m[1]!)) return undefined;
    const token: DirectiveToken = {
      type: "directive",
      raw: m[0],
      name: m[1] as DirectiveName,
      arg: m[2]!.trim(),
      tokens: [],
    };
    this.lexer.blockTokens(m[3] ?? "", token.tokens);
    return token as unknown as Tokens.Generic;
  },
  renderer(t) {
    const token = t as unknown as DirectiveToken;
    const parse = (ts: Token[]) => this.parser.parse(ts);
    const inline = (h: Tokens.Heading) => this.parser.parseInline(h.tokens);

    switch (token.name) {
      case "widget": {
        const id = WIDGET_ID.test(token.arg) ? token.arg : "";
        return `<div class="md-widget" data-widget="${escapeHtml(id)}"></div>\n`;
      }
      case "figure": {
        // A picture from the sources. The reader mounts the image into the
        // empty slot (it knows the lesson's pictures); the body is the
        // caption the author wrote.
        const id = WIDGET_ID.test(token.arg) ? token.arg : "";
        return (
          `<figure class="md-figure" data-figure="${escapeHtml(id)}"><div class="md-figure-media"></div>` +
          `<figcaption>${parse(token.tokens)}</figcaption></figure>\n`
        );
      }
      case "recap":
        return (
          `<div class="md-recap"><p class="md-recap-title">${escapeHtml(token.arg || "What you can do now")}</p>` +
          `${parse(token.tokens)}</div>\n`
        );
      case "cards": {
        const { intro, parts } = sections(token.tokens);
        if (!parts.length) return `<div class="md-cards">${parse(token.tokens)}</div>\n`;
        const cards = parts
          .map((p) => `<div class="md-card"><p class="md-card-title">${inline(p.title)}</p>${parse(p.body)}</div>`)
          .join("");
        return `<div class="md-cards">${parse(intro)}<div class="md-card-grid">${cards}</div></div>\n`;
      }
      case "steps": {
        const list = token.tokens.find((x): x is Tokens.List => x.type === "list");
        const { intro, parts } = sections(token.tokens);
        const steps = parts.length
          ? parts.map((p) => `<p class="md-step-title">${inline(p.title)}</p>${parse(p.body)}`)
          : list
            ? list.items.map((item) => this.parser.parse(item.tokens, !!item.loose))
            : [parse(token.tokens)];
        const lead = parts.length ? parse(intro) : parse(token.tokens.filter((x) => x !== list));
        return (
          `<div class="md-steps">${lead}<ol>` +
          steps.map((s, i) => `<li><span class="md-step-n" aria-hidden="true">${i + 1}</span><div>${s}</div></li>`).join("") +
          `</ol></div>\n`
        );
      }
      case "tabs": {
        const { intro, parts } = sections(token.tokens);
        if (!parts.length) return `<div class="md-tabs">${parse(token.tokens)}</div>\n`;
        const tabs = parts
          .map(
            (p, i) =>
              `<button type="button" role="tab" class="md-tab${i === 0 ? " is-active" : ""}" ` +
              `data-tab="${i}" aria-selected="${i === 0}">${inline(p.title)}</button>`,
          )
          .join("");
        const panels = parts
          .map((p, i) => `<div class="md-tab-panel${i === 0 ? " is-active" : ""}" role="tabpanel" data-panel="${i}">${parse(p.body)}</div>`)
          .join("");
        return `<div class="md-tabs">${parse(intro)}<div class="md-tablist" role="tablist">${tabs}</div>${panels}</div>\n`;
      }
    }
  },
};

/**
 * The one configured instance. `breaks` keeps a single newline a line break,
 * which is how the tutor writes chat.
 */
export const lessonMarked = new Marked({
  breaks: true,
  extensions: [callout, directive],
  renderer: {
    code({ text, lang }) {
      const language = (lang ?? "").trim().split(/\s/)[0] ?? "";
      const cls = language ? ` class="language-${language.replace(/[^\w-]/g, "")}"` : "";
      return `<pre><code${cls}>${highlightHtml(text, language)}</code></pre>\n`;
    },
  },
});

/** Markdown to HTML, unsanitized: the caller sanitizes. */
export function renderLessonMarkdown(source: string): string {
  return lessonMarked.parse(source, { async: false }) as string;
}

/** Top-level tokens, as the reader draws them: one element each. */
export function lessonTokens(source: string): Token[] {
  return lessonMarked.lexer(source).filter((t) => t.type !== "space" && t.type !== "def");
}

/** The widget ids a body places with `:::widget <id>`, in order. */
export function placedWidgets(source: string): string[] {
  return lessonTokens(source)
    .filter((t) => t.type === "directive" && (t as unknown as DirectiveToken).name === "widget")
    .map((t) => (t as unknown as DirectiveToken).arg)
    .filter((id) => WIDGET_ID.test(id));
}
