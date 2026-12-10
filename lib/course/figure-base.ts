/**
 * What every figure page is given, so the agent writes only the diagram.
 *
 * A figure is an interactive diagram of a lesson's idea: its own parts (nodes,
 * arrows, states, a timeline) drawn plainly, which the learner clicks or steps
 * through. It should look like the rest of the product and hold in both
 * themes, without the agent knowing the palette or writing the page twice. So
 * the host adds two things to the page the agent wrote, at submit and at
 * preview alike:
 *
 *   - The base sheet: the app's palette as custom properties on <body>, dark
 *     by default and light under `body[data-theme="light"]`, then the same
 *     class vocabulary the live tutor's widgets use (lib/widgets/theme.ts):
 *     .node, .edge, .card, .callout, buttons, motion. It goes first in <head>,
 *     so the page's own CSS still wins where it says something.
 *   - The theme, set on <body>. The light page is the same page with the other
 *     attribute value, which only works because colours come from variables;
 *     submit refuses literal colours for that reason.
 *
 * The frame is an iframe at an opaque origin (app/api/figure), so the app's own
 * tokens and fonts do not reach it: the values are copied here, and the fonts
 * fall back to the system's.
 */
import { createHash } from "node:crypto";
import { WIDGET_BASE_CSS } from "@/lib/widgets/theme";

/** The app's tokens (app/globals.css), plus two hues for diagrams with several kinds of thing. */
const DARK = {
  "--surface": "#191816",
  "--surface-2": "#211f1d",
  "--surface-3": "#2b2926",
  "--line": "#322f2b",
  "--line-strong": "#47433d",
  "--ink": "#f6f3ed",
  "--ink-2": "#b4ada2",
  "--ink-3": "#857e74",
  "--accent": "#4ac08d",
  "--accent-soft": "rgba(74, 192, 141, 0.13)",
  "--accent-line": "rgba(74, 192, 141, 0.3)",
  "--on-accent": "#06231a",
  "--warn": "#e0a542",
  "--warn-soft": "rgba(224, 165, 66, 0.12)",
  "--danger": "#f0776a",
  "--danger-soft": "rgba(240, 119, 106, 0.12)",
  "--w-blue": "#6aa5ee",
  "--w-blue-soft": "rgba(106, 165, 238, 0.13)",
  "--w-violet": "#a98be8",
  "--w-violet-soft": "rgba(169, 139, 232, 0.13)",
  // What the widget sheet reads for fills, the strong button, verdicts and
  // its six hues. Missing, they fell back to the light theme's values: pale
  // buttons and segmented controls under near-white ink.
  "--muted-2": "#262421",
  "--muted-3": "#302d29",
  "--btn-bg": "#f6f3ed",
  "--btn-ink": "#17150f",
  "--focus": "#4ac08d",
  "--ok": "#5dcd98",
  "--ok-bg": "rgba(93, 205, 152, 0.13)",
  "--warn-bg": "rgba(224, 165, 66, 0.12)",
  "--bad": "#f0776a",
  "--bad-bg": "rgba(240, 119, 106, 0.12)",
  "--lav": "#24223a",
  "--lav-ink": "#aaa0f6",
  "--sky": "#1b283a",
  "--sky-ink": "#81b2f6",
  "--peach": "#36241b",
  "--peach-ink": "#f59a6c",
  "--mint": "#192d24",
  "--mint-ink": "#5dcd98",
  "--butter": "#312b18",
  "--butter-ink": "#e2bf57",
  "--rose": "#36202a",
  "--rose-ink": "#f08dac",
};

const LIGHT: Record<keyof typeof DARK, string> = {
  "--surface": "#ffffff",
  "--surface-2": "#f4f2ee",
  "--surface-3": "#eae7e0",
  "--line": "#e3dfd8",
  "--line-strong": "#cec8bd",
  "--ink": "#17150f",
  "--ink-2": "#55504a",
  "--ink-3": "#837c72",
  "--accent": "#0f6b4a",
  "--accent-soft": "rgba(15, 107, 74, 0.09)",
  "--accent-line": "rgba(15, 107, 74, 0.26)",
  "--on-accent": "#ffffff",
  "--warn": "#8f5d0e",
  "--warn-soft": "rgba(143, 93, 14, 0.1)",
  "--danger": "#ad231a",
  "--danger-soft": "rgba(173, 35, 26, 0.09)",
  "--w-blue": "#1f5fa8",
  "--w-blue-soft": "rgba(31, 95, 168, 0.09)",
  "--w-violet": "#6b4bb3",
  "--w-violet-soft": "rgba(107, 75, 179, 0.09)",
  "--muted-2": "#f1efea",
  "--muted-3": "#e9e6df",
  "--btn-bg": "#17150f",
  "--btn-ink": "#ffffff",
  "--focus": "#0f6b4a",
  "--ok": "#1f7a4f",
  "--ok-bg": "#e2f4ea",
  "--warn-bg": "#fdf1dc",
  "--bad": "#ad231a",
  "--bad-bg": "rgba(173, 35, 26, 0.09)",
  "--lav": "#e8e6fc",
  "--lav-ink": "#6457e0",
  "--sky": "#e1eefc",
  "--sky-ink": "#357fea",
  "--peach": "#fde0cf",
  "--peach-ink": "#e8622a",
  "--mint": "#ddf2e6",
  "--mint-ink": "#1f9a63",
  "--butter": "#fbf1cc",
  "--butter-ink": "#b98600",
  "--rose": "#fce2ea",
  "--rose-ink": "#d94b78",
};

const decls = (vars: Record<string, string>) =>
  Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(";");

export const FIGURE_BASE_CSS = [
  `body{${decls(DARK)};--font-mono:ui-monospace,"Cascadia Code",Consolas,monospace;` +
    `--font-display:ui-sans-serif,system-ui,sans-serif;--ease:cubic-bezier(0.16,1,0.3,1);color-scheme:dark}`,
  `body[data-theme="light"]{${decls(LIGHT)};color-scheme:light}`,
  // The widget sheet is written for a shadow root; here the root is <body>.
  WIDGET_BASE_CSS.replace(":host {", "body {"),
  // After it: the widget sheet's body rule says `font: inherit`, which in a
  // document of its own would be the browser's serif.
  `html{background:var(--w-bg)}` +
    `body{margin:0;padding:16px 18px 14px;background:var(--w-bg);color:var(--w-ink);` +
    `font:15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}` +
    `svg.diagram{display:block;width:100%;height:auto}` +
    `svg .node[tabindex],svg [role="button"]{cursor:pointer}` +
    `svg .node[tabindex]:focus-visible,svg [role="button"]:focus-visible{outline:none;stroke:var(--w-accent);stroke-width:2.5}` +
    `.explain{min-height:3em;margin:10px 0 0}`,
].join("\n");

/** The class list and the contract, for the agent's prompt. */
export const FIGURE_STYLE_GUIDE = [
  "The host adds a base stylesheet first in your page's <head> and sets",
  "data-theme on <body>. Do not copy it or set the theme yourself. It gives you:",
  "- SVG: shapes with .node (.active, .bad), lines with .edge (.active; add .flow",
  "  to run dashes along it), .arrowhead for marker paths, .label-muted for quiet",
  "  text, .fill-accent, .fill-soft, .stroke-accent. svg text is themed, 12px.",
  "  `svg.diagram` scales to the frame's width.",
  "- HTML: .card (.active, .muted), .callout (.warn, .bad), .row, .stack, .split,",
  "  .spread, .eyebrow, .title, .muted, .faint, .small, .mono, .chip (.ok, .bad,",
  "  .warn), .seg (a segmented control of buttons, the current one",
  "  aria-pressed=\"true\"), .dots > span (.on), .meter > span. Buttons, inputs and",
  "  range sliders are styled; button.primary for the main action.",
  "  `.explain` is a paragraph for the current step's explanation.",
  "- Motion: .fade-in, .rise-in, .pop-in (stagger with style=\"--i: N\"), .pulse,",
  "  svg .draw (set style=\"--len: <path length>\"), .flow. Reduced motion turns",
  "  them off for you.",
  "- Colour: only through variables. --w-ink, --w-ink-2, --w-ink-3 (text);",
  "  --w-bg, --w-bg-2, --w-bg-3 (surfaces); --w-line, --w-line-strong;",
  "  --w-accent, --w-accent-soft, --w-on-accent; --w-warn(-soft), --w-bad(-soft);",
  "  and two extra hues for diagrams with several kinds of thing: --w-blue(-soft),",
  "  --w-violet(-soft). A literal colour (#fff, rgb(), white) is refused at",
  "  submit, because the light page is your page with the other theme.",
].join("\n");

/**
 * Changes when the base sheet does. Figure URLs carry it, so a browser that
 * cached a figure under the old sheet asks again instead of keeping it.
 */
export const FIGURE_BASE_REV = createHash("sha1").update(FIGURE_BASE_CSS).digest("base64url").slice(0, 10);

const BASE_TAG = /<style data-figure-base>[\s\S]*?<\/style>/;

/**
 * A stored page with today's base sheet in place of the one it was built
 * with. The sheet is ours, not the agent's, so a fix to it (a token the dark
 * palette lacked) reaches figures already frozen into snapshots. A page
 * without one (an older isometric figure) is returned as it is.
 */
export function rebaseFigure(html: string): string {
  return html.replace(BASE_TAG, () => `<style data-figure-base>${FIGURE_BASE_CSS}</style>`);
}

/**
 * The page as served: the base sheet first in <head>, the theme on <body>.
 * Throws when the page has no <head> or <body> to put them in.
 */
export function withFigureBase(html: string, theme: "dark" | "light"): string {
  const head = /<head\b[^>]*>/i.exec(html);
  if (!head) throw new Error("the page has no <head>");
  let out =
    html.slice(0, head.index + head[0].length) +
    `<style data-figure-base>${FIGURE_BASE_CSS}</style>` +
    html.slice(head.index + head[0].length);

  const body = /<body\b([^>]*)>/i.exec(out);
  if (!body) throw new Error("the page has no <body>");
  const attrs = body[1]!.replace(/\sdata-theme\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.slice(0, body.index) + `<body${attrs} data-theme="${theme}">` + out.slice(body.index + body[0].length);
  return out;
}
