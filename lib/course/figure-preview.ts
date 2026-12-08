/**
 * A picture of a figure, for the agent that is building it.
 *
 * The builder has no browser, so this renders the diagram's resting frame with
 * librsvg (through sharp): the static SVG in the page, before any script runs.
 * Enough to judge layout, labels, overlaps and tones in either theme. It cannot
 * show HTML around the SVG, motion, or a state a click produces; the agent
 * previews a state by writing a copy of the page with that state in the markup.
 *
 * Two translations make a page's SVG renderable on its own:
 *
 *   - The page styles its SVG with classes (the figure base sheet's and its
 *     own), which the SVG does not carry. The page's <style>s are copied in.
 *   - Those rules read colours from custom properties set on <body> (or `.iso`,
 *     in an Anatomy page) per theme. They are resolved to plain values first,
 *     so the render does not depend on which librsvg sharp happens to bundle.
 *
 * The input is model-written, from creator material, so nothing in it may
 * reach outside the string: every reference that is not a fragment or a data:
 * URI is removed before librsvg sees it.
 */
import sharp from "sharp";

export interface PreviewRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export class PreviewError extends Error {}

const MAX_PIXELS = 1600;

/**
 * Render a page's figure (or a lone SVG document) to PNG.
 *
 * `region` crops to part of the viewBox, in the figure's own units, for the
 * close-ups the skill asks for; the crop is rendered at the same output width,
 * so a quarter of the figure comes back at 4x.
 */
export async function renderFigurePreview(
  source: string,
  options: { region?: PreviewRegion; width?: number } = {},
): Promise<Buffer> {
  const svg = standaloneSvg(source, options.region);
  const width = Math.min(Math.max(Math.round(options.width ?? 1200), 200), MAX_PIXELS);
  try {
    return await sharp(Buffer.from(svg), { density: 144, limitInputPixels: 64_000_000 })
      .resize({ width, withoutEnlargement: false })
      .png()
      .toBuffer();
  } catch (err) {
    throw new PreviewError(`could not render: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Exported for tests. */
export function standaloneSvg(source: string, region?: PreviewRegion): string {
  const svg = firstFigureSvg(source);
  if (!svg) throw new PreviewError("no <svg> figure found");

  const theme = /<body\b[^>]*data-theme=["']?light/i.test(source) || /data-theme=["']?light/i.test(svg.open)
    ? "light"
    : "dark";
  const css = resolveVars(pageCss(source), theme);
  const page =
    colourOf(css.vars, "--w-bg") ?? colourOf(css.vars, "--anatomy-card") ?? (theme === "light" ? "#ffffff" : "#191816");

  let open = svg.open;
  const viewBox = /viewBox=["']([^"']+)["']/.exec(open)?.[1];
  if (!viewBox) throw new PreviewError("figure has no viewBox");
  const [vx, vy, vw, vh] = viewBox.split(/[\s,]+/).map(Number);
  const box = region ?? { x: vx!, y: vy!, width: vw!, height: vh! };
  if (![box.x, box.y, box.width, box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) {
    throw new PreviewError("region must be finite with a positive width and height");
  }
  open = open
    .replace(/viewBox=["'][^"']+["']/, `viewBox="${box.x} ${box.y} ${box.width} ${box.height}"`)
    .replace(/\s(?:width|height)=(?:"[^"]*"|'[^']*')/g, "");
  if (!/xmlns=/.test(open)) open = open.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  // librsvg needs a size; the viewBox carries the aspect ratio. Given as a
  // style too, because the page's CSS (`svg.diagram{height:auto}`) outranks
  // the attributes and would leave the root without one.
  open = open
    .replace(/\sstyle=("[^"]*"|'[^']*')/, "")
    .replace(/^<svg/, `<svg width="${box.width}" height="${box.height}" style="width:${box.width}px;height:${box.height}px"`);

  const background = `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" fill="${page}"/>`;
  return defang(asXml(`${open}<style>${css.text}</style>${background}${svg.inner}</svg>`));
}

/**
 * HTML forgives what librsvg's XML parser does not. A page is HTML, and a
 * build that writes `<path data-hold d="…">` or `&nbsp;` renders in every
 * browser and fails here, which cost the first live figure agent several
 * rounds of debugging a preview rather than its figure. Bare and unquoted
 * attributes are quoted, and entities XML lacks become numeric.
 */
export function asXml(svg: string): string {
  // Scripts first: `a < b && c > d` in one would read as a tag. A resting
  // frame never needs them, and `defang` would drop them anyway, but only
  // after the quoting here, so an unquoted href is quoted before it is judged.
  //
  // An unquoted value may hold a `/` (a path, a ratio), but not one right
  // before `>`: HTML would keep it in the value and leave the element open,
  // which no author of `class=a/>` meant, and an open <path> fails the parse.
  const tags = svg.replace(/<script\b[\s\S]*?<\/script>/gi, "").replace(/<([A-Za-z][\w:.-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|(?:[^\s"'>/]|\/(?!>))+))?)*)\s*(\/?)>/g,
    (_, name: string, attrs: string, selfClose: string) => {
      const fixed = attrs.replace(
        /\s+([^\s=/>]+)(?:\s*=\s*("[^"]*"|'[^']*'|(?:[^\s"'>/]|\/(?!>))+))?/g,
        (_a, attr: string, value?: string) => {
          if (value === undefined) return ` ${attr}=""`;
          if (value.startsWith('"') || value.startsWith("'")) return ` ${attr}=${value}`;
          return ` ${attr}="${value}"`;
        },
      );
      return `<${name}${fixed}${selfClose ? "/" : ""}>`;
    });
  return tags
    .replace(/&nbsp;/g, "&#160;")
    .replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, "&amp;");
}

/** The diagram (`svg.diagram`), else an Anatomy figure (`svg.iso-svg`), else the first SVG. */
function firstFigureSvg(source: string): { open: string; inner: string } | null {
  const marked = [/<svg\b[^>]*class=["'][^"']*\bdiagram\b/i, /<svg\b[^>]*class=["'][^"']*\biso-svg\b/i, /<svg\b/i];
  const at = marked.map((re) => source.search(re)).find((i) => i >= 0) ?? -1;
  if (at < 0) return null;
  const openEnd = source.indexOf(">", at);
  if (openEnd < 0) return null;
  // Figures do not nest <svg>; the first close after the open is its own.
  const close = source.indexOf("</svg>", openEnd);
  if (close < 0) return null;
  return { open: source.slice(at, openEnd + 1), inner: source.slice(openEnd + 1, close) };
}

/** Every <style> in the page, in order. A lone standalone SVG carries its own. */
function pageCss(source: string): string {
  return [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
}

interface ResolvedCss {
  text: string;
  vars: Map<string, string>;
}

const ROOT = String.raw`(?::root|html|body|\.iso|\.diagram)`;
const BASE_RULE = new RegExp(`^${ROOT}$`, "i");
const THEME_RULE = (theme: string) => new RegExp(`^${ROOT}?\\[data-theme=["']?${theme}["']?\\]$`, "i");
const VAR = /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g;

/**
 * Inline the custom properties a theme defines. Definitions are read from the
 * root rules (`body`, `:root`, `html`, `.iso`, `.diagram`) and then overlaid
 * by the same selectors qualified with the theme, e.g.
 * `body[data-theme="light"]`.
 */
export function resolveVars(css: string, theme: "dark" | "light"): ResolvedCss {
  const vars = new Map<string, string>();
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...plain.matchAll(/([^{}]*)\{([^{}]*)\}/g)];
  const take = (selector: RegExp) => {
    for (const [, sel, body] of rules) {
      if (!sel!.split(",").some((s) => selector.test(s.trim()))) continue;
      for (const decl of body!.split(";")) {
        const at = decl.indexOf(":");
        if (at < 0) continue;
        const name = decl.slice(0, at).trim();
        if (name.startsWith("--")) vars.set(name, decl.slice(at + 1).trim());
      }
    }
  };
  take(BASE_RULE);
  take(THEME_RULE(theme));
  return { text: substitute(plain, vars), vars };
}

/** Nested var() fallbacks resolve from the inside out. */
function substitute(text: string, vars: Map<string, string>): string {
  for (let pass = 0; pass < 4 && text.includes("var("); pass++) {
    text = text.replace(VAR, (_, name: string, fallback?: string) => vars.get(name) ?? fallback?.trim() ?? "initial");
  }
  return text;
}

function colourOf(vars: Map<string, string>, name: string): string | undefined {
  const v = vars.has(name) ? substitute(vars.get(name)!, vars) : undefined;
  return v && /^(?:#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(v) ? v : undefined;
}

/** Strip everything that could make librsvg reach outside the string. */
function defang(svg: string): string {
  return svg
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\s(?:xlink:)?href\s*=\s*("([^"]*)"|'([^']*)')/gi, (attr, _q, a?: string, b?: string) => {
      const value = (a ?? b ?? "").trim();
      return value.startsWith("#") || /^data:image\//i.test(value) ? attr : "";
    })
    .replace(/@import[^;]*;/gi, "")
    .replace(/url\(\s*(['"]?)(?!#)[^)]*\)/gi, "none");
}
