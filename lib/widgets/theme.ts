/**
 * The look every widget starts from.
 *
 * `@arrow-js/sandbox` injects a source map's `main.css` into the widget's
 * shadow root. The host prepends this sheet to whatever the tutor wrote, so a
 * widget is legible and on-brand before it styles anything, and the tutor's own
 * CSS (which comes after) still wins where it says something.
 *
 * Why it exists. Widgets used to start from nothing, so every one carried its
 * own palette, and the palettes were written for a white page: a widget that
 * set `button { background: #fff }` and no `color` inherited the dark theme's
 * near-white ink through the shadow boundary and drew blank buttons. Colour now
 * comes from the app's tokens, which custom properties carry into the shadow
 * root, so light and dark both hold without the tutor knowing which is on.
 *
 * The class vocabulary below is the other half: cards, callouts, chips,
 * segmented controls, diagram parts and motion, ready to use by name. A widget
 * that composes these is shorter to write, which matters because the tutor
 * writes every one of them live, and it looks like the rest of the product.
 * `WIDGET_STYLE_GUIDE` is the same list in words, for the tutor.
 *
 * Every token has a fallback so a widget mounted outside the app (a test page,
 * the studio preview) still renders.
 */

export const WIDGET_BASE_CSS = String.raw`
:host {
  --w-ink: var(--ink, #17150f);
  --w-ink-2: var(--ink-2, #55504a);
  --w-ink-3: var(--ink-3, #837c72);
  --w-bg: var(--surface, #ffffff);
  --w-bg-2: var(--surface-2, #f4f2ee);
  --w-bg-3: var(--surface-3, #eae7e0);
  --w-line: var(--line, #e3dfd8);
  --w-line-strong: var(--line-strong, #cec8bd);
  --w-accent: var(--accent, #0f6b4a);
  --w-accent-soft: var(--accent-soft, rgba(15, 107, 74, 0.09));
  --w-accent-line: var(--accent-line, rgba(15, 107, 74, 0.26));
  --w-on-accent: var(--on-accent, #ffffff);
  --w-warn: var(--warn, #8f5d0e);
  --w-warn-soft: var(--warn-soft, rgba(143, 93, 14, 0.1));
  --w-bad: var(--danger, #ad231a);
  --w-bad-soft: var(--danger-soft, rgba(173, 35, 26, 0.09));
  --w-mono: var(--font-mono, ui-monospace, Consolas, monospace);
  --w-display: var(--font-display, ui-sans-serif, system-ui, sans-serif);
  --w-ease: var(--ease, cubic-bezier(0.16, 1, 0.3, 1));
  --w-r: 10px;
  display: block;
  color: var(--w-ink);
  font: inherit;
  line-height: 1.5;
}
*, *::before, *::after { box-sizing: border-box; }
p { margin: 0 0 8px; }
h1, h2, h3, h4 { font-family: var(--w-display); margin: 0 0 8px; line-height: 1.25; letter-spacing: -0.01em; }
h3 { font-size: 1.05rem; } h4 { font-size: 0.95rem; }

/* Controls. Every one sets both colour and background, never one alone. */
button {
  font: inherit; color: var(--w-ink); background: var(--w-bg-2);
  border: 1px solid var(--w-line-strong); border-radius: 8px;
  padding: 6px 12px; cursor: pointer; text-align: left;
  transition: background 0.15s, border-color 0.15s, color 0.15s, transform 0.1s;
}
button:hover:not(:disabled) { background: var(--w-bg-3); border-color: var(--w-ink-3); }
button:active:not(:disabled) { transform: translateY(1px); }
button:disabled { opacity: 0.55; cursor: default; }
button.primary { background: var(--w-accent); border-color: var(--w-accent); color: var(--w-on-accent); }
button.primary:hover:not(:disabled) { background: var(--w-accent); filter: brightness(1.08); }
button.ghost { background: transparent; border-color: transparent; }
button[aria-pressed="true"], button.selected { background: var(--w-accent-soft); border-color: var(--w-accent); color: var(--w-ink); }
button.correct { background: var(--w-accent-soft); border-color: var(--w-accent); }
button.wrong { background: var(--w-bad-soft); border-color: var(--w-bad); }
input, select, textarea {
  font: inherit; color: var(--w-ink); background: var(--w-bg);
  border: 1px solid var(--w-line-strong); border-radius: 8px; padding: 6px 10px;
}
input[type="range"] { accent-color: var(--w-accent); padding: 0; border: 0; background: none; }
input[type="checkbox"], input[type="radio"] { accent-color: var(--w-accent); }
:focus-visible { outline: 2px solid var(--w-accent); outline-offset: 2px; }

/* Code. */
code, pre, .mono { font-family: var(--w-mono); font-size: 0.88em; }
code { background: var(--w-bg-2); border: 1px solid var(--w-line); padding: 0.05em 0.35em; border-radius: 5px; }
pre { background: var(--w-bg-2); border: 1px solid var(--w-line); border-radius: var(--w-r); padding: 10px 12px; margin: 0 0 8px; overflow: auto; line-height: 1.55; }
pre code { background: none; border: 0; padding: 0; font-size: 1em; }
.line { display: block; padding: 0 6px; margin: 0 -6px; border-radius: 4px; }
.line.hl { background: var(--w-accent-soft); box-shadow: inset 2px 0 0 var(--w-accent); }
.line.add { background: var(--w-accent-soft); }
.line.del { background: var(--w-bad-soft); text-decoration: line-through; text-decoration-color: var(--w-bad); }

/* Layout. */
.stack { display: flex; flex-direction: column; gap: 10px; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.split { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
.center { display: grid; place-items: center; text-align: center; }
.spread { display: flex; align-items: center; justify-content: space-between; gap: 8px; }

/* Surfaces. */
.card { background: var(--w-bg); border: 1px solid var(--w-line); border-radius: var(--w-r); padding: 12px 14px; }
.card.raised { box-shadow: 0 2px 4px rgba(0,0,0,0.05), 0 12px 28px -14px rgba(0,0,0,0.3); }
.card.active { border-color: var(--w-accent); box-shadow: 0 0 0 3px var(--w-accent-soft); }
.card.muted { background: var(--w-bg-2); }
.callout { border-left: 3px solid var(--w-accent); background: var(--w-accent-soft); border-radius: 0 var(--w-r) var(--w-r) 0; padding: 10px 12px; }
.callout.warn { border-left-color: var(--w-warn); background: var(--w-warn-soft); }
.callout.bad { border-left-color: var(--w-bad); background: var(--w-bad-soft); }
.divider { height: 1px; background: var(--w-line); border: 0; margin: 10px 0; }

/* Text. */
.eyebrow { font-size: 0.72rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--w-ink-3); }
.title { font-family: var(--w-display); font-weight: 600; font-size: 1.05rem; }
.big { font-family: var(--w-display); font-size: 2rem; font-weight: 600; line-height: 1.1; font-variant-numeric: tabular-nums; }
.muted { color: var(--w-ink-2); } .faint { color: var(--w-ink-3); } .small { font-size: 0.82rem; }
.ok { color: var(--w-accent); } .bad { color: var(--w-bad); } .warn { color: var(--w-warn); }

/* Chips and badges. */
.chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 9px; border-radius: 999px; font-size: 0.78rem; border: 1px solid var(--w-line-strong); background: var(--w-bg-2); color: var(--w-ink-2); }
.chip.ok { border-color: var(--w-accent-line); background: var(--w-accent-soft); color: var(--w-accent); }
.chip.bad { border-color: var(--w-bad); background: var(--w-bad-soft); color: var(--w-bad); }
.chip.warn { border-color: var(--w-warn); background: var(--w-warn-soft); color: var(--w-warn); }

/* Segmented control: a .seg of buttons, the current one aria-pressed. */
.seg { display: inline-flex; padding: 3px; gap: 2px; border-radius: 10px; background: var(--w-bg-2); border: 1px solid var(--w-line); }
.seg button { border-color: transparent; background: transparent; padding: 4px 12px; border-radius: 7px; }
.seg button[aria-pressed="true"] { background: var(--w-bg); border-color: var(--w-line-strong); box-shadow: 0 1px 2px rgba(0,0,0,0.08); }

/* Progress. */
.meter { height: 8px; border-radius: 999px; background: var(--w-bg-3); overflow: hidden; }
.meter > span { display: block; height: 100%; background: var(--w-accent); border-radius: inherit; transition: width 0.4s var(--w-ease); }
.dots { display: flex; gap: 6px; } .dots > span { width: 8px; height: 8px; border-radius: 50%; background: var(--w-bg-3); transition: background 0.2s; } .dots > span.on { background: var(--w-accent); }

/* Diagrams. SVG text and strokes follow the theme; classes on shapes. */
svg { max-width: 100%; height: auto; overflow: visible; }
svg text { fill: var(--w-ink); font-family: inherit; font-size: 12px; }
svg .label-muted { fill: var(--w-ink-3); }
svg .node { fill: var(--w-bg-2); stroke: var(--w-line-strong); stroke-width: 1.25; transition: fill 0.25s, stroke 0.25s; }
svg .node.active { fill: var(--w-accent-soft); stroke: var(--w-accent); stroke-width: 2; }
svg .node.bad { fill: var(--w-bad-soft); stroke: var(--w-bad); }
svg .edge { fill: none; stroke: var(--w-ink-3); stroke-width: 1.5; transition: stroke 0.25s; }
svg .edge.active { stroke: var(--w-accent); stroke-width: 2; }
svg .arrowhead { fill: var(--w-ink-3); }
svg .fill-accent { fill: var(--w-accent); } svg .fill-soft { fill: var(--w-accent-soft); }
svg .stroke-accent { stroke: var(--w-accent); }

/* Motion. Short, eased, and off for anyone who asked for less. Stagger with
   style="--i: 2" on siblings. */
@keyframes w-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes w-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes w-pop { 0% { opacity: 0; transform: scale(0.92); } 70% { transform: scale(1.02); } 100% { opacity: 1; transform: none; } }
@keyframes w-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
@keyframes w-shake { 0%, 100% { transform: none; } 25% { transform: translateX(-4px); } 75% { transform: translateX(4px); } }
@keyframes w-flow { to { stroke-dashoffset: -20; } }
@keyframes w-draw { from { stroke-dashoffset: var(--len, 400); } to { stroke-dashoffset: 0; } }
.fade-in { animation: w-fade 0.35s var(--w-ease) both; animation-delay: calc(var(--i, 0) * 70ms); }
.rise-in { animation: w-rise 0.45s var(--w-ease) both; animation-delay: calc(var(--i, 0) * 70ms); }
.pop-in { animation: w-pop 0.4s var(--w-ease) both; animation-delay: calc(var(--i, 0) * 70ms); }
.pulse { animation: w-pulse 1.4s ease-in-out infinite; }
.shake { animation: w-shake 0.3s ease-in-out 2; }
svg .flow { stroke-dasharray: 6 4; animation: w-flow 0.8s linear infinite; }
svg .draw { stroke-dasharray: var(--len, 400); animation: w-draw 0.9s var(--w-ease) both; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }
}
`;

/**
 * The same vocabulary, written for the tutor. Returned by
 * `readReference({what:"widget_recipes"})` rather than put in the tool
 * description, which is part of the cached prefix.
 */
export const WIDGET_STYLE_GUIDE = [
  "STYLING. The host gives every widget a themed base stylesheet, light and " +
    "dark. Use its classes and you rarely need CSS of your own:",
  "- Surfaces: .card (.raised, .active, .muted), .callout (.warn, .bad), .divider",
  "- Layout: .stack (vertical), .row (wrapping), .split (columns that wrap), .grid (tiles), .center, .spread",
  "- Text: .eyebrow, .title, .big (a stat), .muted, .faint, .small, .ok, .bad, .warn, .mono",
  "- Controls: button is styled; button.primary for the commit action, button.ghost; " +
    "aria-pressed=\"true\" or .selected for the chosen one; .correct and .wrong after answering. " +
    "A .seg of buttons is a segmented control. Inputs, selects and range sliders are styled.",
  "- Chips: .chip (.ok, .bad, .warn). Progress: .meter > span (set width), .dots > span (.on).",
  "- Code: pre/code are styled; wrap lines in <span class=\"line\"> and add .hl, .add or .del.",
  "- SVG diagrams: class shapes .node (.active, .bad), lines .edge (.active, add .flow to animate " +
    "dashes along it), .arrowhead for marker paths, text is themed; .fill-accent, .fill-soft, " +
    ".stroke-accent. Put a viewBox on the <svg> and let it scale.",
  "- Motion: .fade-in, .rise-in, .pop-in (stagger siblings with style=\"--i: N\"), .pulse, .shake " +
    "(wrong answer), svg .draw (strokes draw themselves; set style=\"--len: <path length>\"). " +
    "Reduced-motion users get none of it automatically.",
  "COLOUR. If you write main.css, use the theme variables, never literal colours: " +
    "--w-ink, --w-ink-2, --w-ink-3 (text), --w-bg, --w-bg-2, --w-bg-3 (surfaces), --w-line, " +
    "--w-line-strong, --w-accent, --w-accent-soft, --w-on-accent, --w-warn(-soft), --w-bad(-soft). " +
    "A literal #fff or #000 breaks in one of the two themes. Anything that sets a background " +
    "sets a colour too.",
].join("\n");

/**
 * True when the widget paints with literal colours instead of the theme's.
 *
 * Such a widget was designed against a white page (that is what models draw
 * by default), and under the dark theme its literal backgrounds meet inherited
 * light ink: blank buttons, invisible labels. The host mounts it on the light
 * palette it was designed for instead (`data-palette="light"`), which is
 * always legible, if not dark. Looks at main.css and at inline styles and SVG
 * paint attributes anywhere in the source.
 */
export function usesLiteralColours(source: Record<string, string>): boolean {
  const literal = String.raw`(#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|\b(white|black)\b)`;
  const property = new RegExp(
    String.raw`(^|[\s;{"'])(color|background(-color)?|fill|stroke|border(-color)?)\s*[:=]\s*["']?\s*` +
      literal,
    "i",
  );
  return Object.values(source).some((text) => property.test(text));
}

/** The source map as mounted: the base sheet first, the tutor's CSS after it. */
export function withTheme(source: Record<string, string>): Record<string, string> {
  const own = source["main.css"];
  return {
    ...source,
    "main.css": own ? `${WIDGET_BASE_CSS}\n/* widget */\n${own}` : WIDGET_BASE_CSS,
  };
}
