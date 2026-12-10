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
 * Every token has a fallback so a widget mounted outside the app (a test page)
 * still renders.
 */

export const WIDGET_BASE_CSS = String.raw`
:host {
  --w-ink: var(--ink, #1e1e24);
  --w-ink-2: var(--ink-2, #6e6e78);
  --w-ink-3: var(--ink-3, #a3a3ac);
  --w-bg: var(--surface, #ffffff);
  --w-bg-2: var(--surface-2, #f8f7f4);
  --w-bg-3: var(--surface-3, #f1efea);
  --w-fill: var(--muted-2, #f1efea);
  --w-fill-2: var(--muted-3, #e9e6df);
  --w-line: var(--line, #efede8);
  --w-line-strong: var(--line-strong, #e2dfd8);
  --w-accent: var(--accent, #6457e0);
  --w-accent-soft: var(--accent-soft, #efedfc);
  --w-accent-line: var(--accent-line, #d0cbf6);
  --w-on-accent: var(--on-accent, #ffffff);
  --w-strong: var(--btn-bg, #25252b);
  --w-on-strong: var(--btn-ink, #ffffff);
  --w-focus: var(--focus, #6b5fe3);
  --w-ok: var(--ok, #1f9a63);
  --w-ok-soft: var(--ok-bg, #e2f4ea);
  --w-warn: var(--warn, #c27a00);
  --w-warn-soft: var(--warn-bg, #fdf1dc);
  --w-bad: var(--bad, #d9383e);
  --w-bad-soft: var(--bad-bg, #fde9e9);
  --w-lav: var(--lav, #e8e6fc);       --w-lav-ink: var(--lav-ink, #6457e0);
  --w-sky: var(--sky, #e1eefc);       --w-sky-ink: var(--sky-ink, #357fea);
  --w-peach: var(--peach, #fde0cf);   --w-peach-ink: var(--peach-ink, #e8622a);
  --w-mint: var(--mint, #ddf2e6);     --w-mint-ink: var(--mint-ink, #1f9a63);
  --w-butter: var(--butter, #fbf1cc); --w-butter-ink: var(--butter-ink, #b98600);
  --w-rose: var(--rose, #fce2ea);     --w-rose-ink: var(--rose-ink, #d94b78);
  --w-mono: var(--font-mono, ui-monospace, Consolas, monospace);
  --w-display: var(--font-display, ui-sans-serif, system-ui, sans-serif);
  --w-ease: var(--ease, cubic-bezier(0.16, 1, 0.3, 1));
  --w-spring: var(--spring, cubic-bezier(0.34, 1.4, 0.64, 1));
  --w-r: 14px;
  display: block;
  color: var(--w-ink);
  font: inherit;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
*, *::before, *::after { box-sizing: border-box; }
p { margin: 0 0 8px; } p:last-child { margin-bottom: 0; }
h1, h2, h3, h4 { font-family: var(--w-display); margin: 0 0 8px; line-height: 1.25; letter-spacing: -0.01em; }
h3 { font-size: 1.05rem; } h4 { font-size: 0.95rem; }

/* Controls. Filled and borderless, like the app's own. Every variant sets
   ink and fill together through --b-*, so no state can leave white on white. */
button {
  --b-bg: var(--w-fill); --b-hover: var(--w-fill-2); --b-ink: var(--w-ink); --b-ring: transparent;
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  min-height: 36px; padding: 8px 14px; border: 0; border-radius: 10px;
  font: inherit; font-size: 0.875rem; font-weight: 500; line-height: 1.25; text-align: center;
  color: var(--b-ink); background: var(--b-bg); box-shadow: inset 0 0 0 1.5px var(--b-ring);
  cursor: pointer; user-select: none;
  transition: background 0.15s, color 0.15s, box-shadow 0.2s, transform 0.12s var(--w-ease), opacity 0.15s;
}
button:hover:not(:disabled) { background: var(--b-hover); }
button:active:not(:disabled) { transform: translateY(1px) scale(0.985); }
button:disabled { opacity: 0.45; cursor: default; }
button.primary { --b-bg: var(--w-strong); --b-hover: var(--w-strong); --b-ink: var(--w-on-strong); }
button.primary:hover:not(:disabled) { box-shadow: 0 2px 4px rgba(0,0,0,0.06), 0 10px 22px -12px rgba(0,0,0,0.45); }
button.accent { --b-bg: var(--w-accent); --b-hover: var(--w-accent); --b-ink: var(--w-bg); }
button.ghost { --b-bg: transparent; --b-hover: var(--w-bg-2); --b-ink: var(--w-ink-2); }
button.outline { --b-bg: var(--w-bg); --b-hover: var(--w-bg-2); --b-ring: var(--w-line-strong); }
button.sm { min-height: 30px; padding: 5px 10px; font-size: 0.8rem; border-radius: 8px; }
button.lg { min-height: 44px; padding: 11px 20px; font-size: 0.95rem; border-radius: 12px; }
button.block { width: 100%; }
button:is([aria-pressed="true"], [aria-pressed=""], .selected) { --b-bg: var(--w-accent-soft); --b-hover: var(--w-accent-soft); --b-ring: var(--w-accent); }
button.correct { --b-bg: var(--w-ok-soft); --b-hover: var(--w-ok-soft); --b-ink: var(--w-ok); --b-ring: var(--w-ok); }
button.wrong { --b-bg: var(--w-bad-soft); --b-hover: var(--w-bad-soft); --b-ink: var(--w-bad); --b-ring: var(--w-bad); }
input, select, textarea {
  font: inherit; font-size: 0.9rem; color: var(--w-ink); background: var(--w-bg);
  border: 0; border-radius: 10px; padding: 8px 12px; box-shadow: inset 0 0 0 1px var(--w-line-strong);
  transition: box-shadow 0.15s;
}
input:focus, select:focus, textarea:focus { outline: none; box-shadow: inset 0 0 0 1.5px var(--w-accent), 0 0 0 4px var(--w-accent-soft); }
input[type="checkbox"], input[type="radio"] { accent-color: var(--w-accent); box-shadow: none; }
input[type="range"] { -webkit-appearance: none; appearance: none; width: 100%; height: 22px; padding: 0; background: transparent; box-shadow: none; accent-color: var(--w-accent); }
input[type="range"]::-webkit-slider-runnable-track { height: 6px; border-radius: 999px; background: var(--w-fill-2); }
input[type="range"]::-webkit-slider-thumb { -webkit-appearance: none; width: 18px; height: 18px; margin-top: -6px; border-radius: 50%; background: var(--w-bg); box-shadow: 0 0 0 2px var(--w-accent), 0 2px 6px rgba(0,0,0,0.2); }
input[type="range"]::-moz-range-track { height: 6px; border-radius: 999px; background: var(--w-fill-2); }
input[type="range"]::-moz-range-thumb { width: 18px; height: 18px; border: 0; border-radius: 50%; background: var(--w-bg); box-shadow: 0 0 0 2px var(--w-accent), 0 2px 6px rgba(0,0,0,0.2); }
:focus-visible { outline: 2px solid var(--w-focus); outline-offset: 2px; }

/* The thing being asked about: one short sentence, set large on a soft
   accent wash, with an optional .eyebrow above and a pre below. */
.prompt {
  display: grid; gap: 6px; padding: 18px 20px; border-radius: 16px;
  background: linear-gradient(135deg, var(--w-accent-soft), transparent 65%), var(--w-bg-2);
  box-shadow: inset 0 0 0 1px var(--w-line);
  animation: w-rise 0.35s var(--w-ease) both;
}
.prompt > :not(.eyebrow, pre, .row, .chip) {
  margin: 0; font-family: var(--w-display); font-size: 1.12rem; font-weight: 600;
  line-height: 1.35; letter-spacing: -0.01em; text-wrap: balance;
}
.prompt pre { margin: 6px 0 0; background: var(--w-bg); }

/* Answer options. A .choices of button.choice, each with an optional
   <span class="key">A</span> and <span class="why">…</span> revealed after.
   .selected while picking; .correct / .wrong once answered (the key turns into
   a tick or a cross); .dim on the rest. .choices.inline turns them into an
   even grid of tiles for short labels, each with an optional <small> hint. */
.choices { display: grid; gap: 8px; }
.choice {
  --b-bg: var(--w-bg-2); --b-hover: var(--w-fill); --b-ring: var(--w-line);
  position: relative; justify-content: flex-start; width: 100%; min-height: 50px;
  padding: 11px 14px; gap: 12px; border-radius: 14px; text-align: left;
  transition: background 0.15s, color 0.15s, box-shadow 0.2s, transform 0.2s var(--w-spring), opacity 0.2s;
}
.choice:hover:not(:disabled) { transform: translateY(-1px); box-shadow: inset 0 0 0 1.5px var(--b-ring), 0 10px 20px -14px rgba(0,0,0,0.55); }
.choice > span:not(.key) { flex: 1; min-width: 0; }
.choice small { display: block; font-size: 0.75rem; font-weight: 400; color: var(--w-ink-3); }
.choice .key {
  display: grid; place-items: center; flex: none; width: 26px; height: 26px; border-radius: 8px;
  background: var(--w-bg); color: var(--w-ink-2); font-size: 0.72rem; font-weight: 600;
  box-shadow: inset 0 0 0 1px var(--w-line);
  transition: background 0.2s, color 0.2s, transform 0.3s var(--w-spring);
}
.choice[class*="hue-"] .key { background: var(--hue); color: var(--hue-ink); box-shadow: none; }
.choice .why { display: block; margin-top: 3px; font-size: 0.8rem; font-weight: 400; color: var(--w-ink-2); animation: w-fade 0.3s var(--w-ease) both; }
.choice:is(.selected, [aria-pressed="true"], [aria-pressed=""]) .key { background: var(--w-accent); color: var(--w-bg); box-shadow: none; }
.choice:is(.correct, .wrong) .key { font-size: 0; transform: scale(1.08); color: var(--w-bg); box-shadow: none; }
.choice.correct .key { background: var(--w-ok); } .choice.correct .key::after { content: "\2713"; font-size: 0.8rem; }
.choice.wrong .key { background: var(--w-bad); } .choice.wrong .key::after { content: "\2715"; font-size: 0.72rem; }
.choice.wrong { animation: w-shake 0.28s ease-in-out 2; }
.choice.dim { opacity: 0.45; }
.choices.inline { grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; }
.choices.inline .choice {
  flex-direction: column; justify-content: center; align-items: center; gap: 6px;
  min-height: 78px; padding: 14px 12px; text-align: center; font-weight: 600;
}
.choices.inline .choice > span:not(.key) { flex: none; }
/* A tile without a key has nothing to turn into a tick: it wears a badge. */
.choices.inline .choice:not(:has(.key)):is(.correct, .wrong)::after {
  position: absolute; top: 8px; right: 8px; display: grid; place-items: center;
  width: 20px; height: 20px; border-radius: 50%; color: var(--w-bg); font-size: 0.7rem; font-weight: 700;
  animation: w-pop 0.3s var(--w-spring) both;
}
.choices.inline .choice.correct:not(:has(.key))::after { content: "\2713"; background: var(--w-ok); }
.choices.inline .choice.wrong:not(:has(.key))::after { content: "\2715"; background: var(--w-bad); }

/* Feedback after an answer: an icon, a short verdict in <strong>, the why, and
   optionally the next action as a button at the end of the same strip. The
   tone is a wash from the left and the verdict's colour, not a slab. */
.feedback {
  --tone: var(--w-ink-3); --tone-soft: var(--w-fill);
  display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 14px;
  background: linear-gradient(90deg, var(--tone-soft), transparent 75%), var(--w-bg-2);
  box-shadow: inset 0 0 0 1px var(--w-line);
  color: var(--w-ink); font-size: 0.9rem;
  animation: w-rise 0.35s var(--w-ease) both;
}
.feedback::before {
  content: "i"; display: grid; place-items: center; flex: none; width: 24px; height: 24px;
  border-radius: 50%; background: var(--tone); color: var(--w-bg); font-size: 0.72rem; font-weight: 700;
}
.feedback > span { flex: 1; min-width: 0; color: var(--w-ink-2); }
.feedback strong { display: block; color: var(--tone); font-weight: 600; }
.feedback > button { flex: none; }
.feedback.ok { --tone: var(--w-ok); --tone-soft: var(--w-ok-soft); } .feedback.ok::before { content: "\2713"; }
.feedback.bad { --tone: var(--w-bad); --tone-soft: var(--w-bad-soft); } .feedback.bad::before { content: "\2715"; }
.feedback.warn { --tone: var(--w-warn); --tone-soft: var(--w-warn-soft); } .feedback.warn::before { content: "!"; }
/* .ok/.bad/.warn are also text colours; on these surfaces the tone says it and the text stays ink. */
:is(.feedback, .callout):is(.ok, .bad, .warn), .card.muted { color: var(--w-ink); }

/* Code. Hand-highlight with .tk-* spans; mark lines with .line (.hl .add .del). */
code, pre, .mono { font-family: var(--w-mono); font-size: 0.86em; font-variant-ligatures: none; font-feature-settings: "liga" 0, "calt" 0; }
code { background: var(--w-bg-2); padding: 0.1em 0.4em; border-radius: 6px; }
pre { background: var(--w-bg-2); border-radius: 12px; padding: 12px 14px; margin: 0 0 8px; overflow: auto; line-height: 1.6; }
pre code { background: none; padding: 0; font-size: 1em; }
.line { display: block; padding: 0 8px; margin: 0 -8px; border-radius: 6px; transition: background 0.25s, box-shadow 0.25s, opacity 0.25s; }
.line.hl { background: var(--w-accent-soft); box-shadow: inset 2px 0 0 var(--w-accent); border-radius: 0 6px 6px 0; }
.line.add { background: var(--w-ok-soft); }
.line.del { background: var(--w-bad-soft); text-decoration: line-through; text-decoration-color: var(--w-bad); }
.line.dim { opacity: 0.4; }
.tk-kw { color: var(--w-lav-ink); } .tk-fn { color: var(--w-sky-ink); } .tk-str { color: var(--w-mint-ink); }
.tk-num { color: var(--w-peach-ink); } .tk-op { color: var(--w-rose-ink); } .tk-com { color: var(--w-ink-3); font-style: italic; }
.tk-note { color: var(--w-butter-ink); font-weight: 500; padding: 1px 6px; border-radius: 6px; background: var(--w-butter); }
.tk-type { color: var(--w-butter-ink); } .tk-tag { color: var(--w-rose-ink); } .tk-attr { color: var(--w-butter-ink); }
.kbd { font: 600 0.72rem var(--w-mono); padding: 1px 6px; border-radius: 6px; background: var(--w-bg); box-shadow: 0 0 0 1px var(--w-line-strong), inset 0 -1px 0 var(--w-line-strong); }

/* Layout. */
.stack { display: flex; flex-direction: column; gap: 12px; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.split { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); align-items: start; gap: 12px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
.center { display: grid; place-items: center; text-align: center; }
.spread { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.grow { flex: 1; min-width: 0; }

/* Surfaces. */
.card { background: var(--w-bg); border: 1px solid var(--w-line); border-radius: var(--w-r); padding: 14px 16px; }
.card.raised { background: var(--w-bg-2); border-color: var(--w-line); box-shadow: 0 1px 2px rgba(0,0,0,0.05), 0 14px 30px -18px rgba(0,0,0,0.45); }
.card.active { border-color: var(--w-accent); box-shadow: 0 0 0 4px var(--w-accent-soft); }
.card.muted { background: var(--w-bg-2); border-color: transparent; }
.tile { display: grid; align-content: start; gap: 4px; padding: 12px 14px; border-radius: 12px; background: var(--w-bg-2); }
.callout { border-left: 3px solid var(--w-accent); background: var(--w-accent-soft); border-radius: 0 12px 12px 0; padding: 10px 14px; }
.callout.warn { border-left-color: var(--w-warn); background: var(--w-warn-soft); }
.callout.bad { border-left-color: var(--w-bad); background: var(--w-bad-soft); }
.callout.ok { border-left-color: var(--w-ok); background: var(--w-ok-soft); }
.divider { height: 1px; background: var(--w-line); border: 0; margin: 12px 0; }

/* Hues: six soft colours with an ink each, light and dark. Put .hue-mint (and
   friends) on a .card, .tile, .chip, .callout, .bucket, .bar, or an SVG
   .node/.edge/text, to tell categories apart. */
.hue-lav { --hue: var(--w-lav); --hue-ink: var(--w-lav-ink); }
.hue-sky { --hue: var(--w-sky); --hue-ink: var(--w-sky-ink); }
.hue-peach { --hue: var(--w-peach); --hue-ink: var(--w-peach-ink); }
.hue-mint { --hue: var(--w-mint); --hue-ink: var(--w-mint-ink); }
.hue-butter { --hue: var(--w-butter); --hue-ink: var(--w-butter-ink); }
.hue-rose { --hue: var(--w-rose); --hue-ink: var(--w-rose-ink); }
:is(.card, .tile, .callout, .chip)[class*="hue-"] { background: var(--hue); border-color: transparent; }
.callout[class*="hue-"] { border-left-color: var(--hue-ink); }
.chip[class*="hue-"], .eyebrow[class*="hue-"] { color: var(--hue-ink); }

/* Text. */
.eyebrow { font-size: 0.7rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--w-ink-3); }
.title { font-family: var(--w-display); font-weight: 600; font-size: 1.05rem; line-height: 1.3; letter-spacing: -0.01em; }
.big { font-family: var(--w-display); font-size: 2.1rem; font-weight: 600; line-height: 1.05; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.muted { color: var(--w-ink-2); } .faint { color: var(--w-ink-3); } .small { font-size: 0.82rem; }
.num { font-variant-numeric: tabular-nums; }
.ok { color: var(--w-ok); } .bad { color: var(--w-bad); } .warn { color: var(--w-warn); }

/* Chips and badges. */
.chip { display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border-radius: 999px; font-size: 0.75rem; font-weight: 500; background: var(--w-fill); color: var(--w-ink-2); font-variant-numeric: tabular-nums; }
.chip.ok { background: var(--w-ok-soft); color: var(--w-ok); }
.chip.bad { background: var(--w-bad-soft); color: var(--w-bad); }
.chip.warn { background: var(--w-warn-soft); color: var(--w-warn); }
.chip.accent { background: var(--w-accent-soft); color: var(--w-accent); }

/* Segmented control: a .seg of buttons, the current one .selected or aria-pressed="true". */
.seg { display: inline-flex; padding: 3px; gap: 2px; border-radius: 12px; background: var(--w-fill); }
.seg button { --b-bg: transparent; --b-hover: transparent; --b-ink: var(--w-ink-2); --b-ring: transparent; min-height: 30px; padding: 5px 12px; border-radius: 9px; }
.seg button:hover:not(:disabled) { --b-ink: var(--w-ink); }
.seg button:is([aria-pressed="true"], [aria-pressed=""], .selected) { --b-bg: var(--w-bg); --b-hover: var(--w-bg); --b-ink: var(--w-ink); box-shadow: 0 1px 2px rgba(0,0,0,0.08), 0 1px 1px rgba(0,0,0,0.04); }

/* Tabs: a .tabs of buttons, underlined when .selected. */
.tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--w-line); }
.tabs button { --b-bg: transparent; --b-hover: transparent; --b-ink: var(--w-ink-2); --b-ring: transparent; border-radius: 0; padding: 8px 10px; box-shadow: inset 0 -2px 0 transparent; }
.tabs button:is([aria-selected="true"], [aria-pressed="true"], .selected) { --b-ink: var(--w-ink); box-shadow: inset 0 -2px 0 var(--w-ink); }

/* Switch: <button class="switch" role="switch" aria-checked="true|false">Label</button>, or .on. */
button.switch { --b-bg: transparent; --b-hover: transparent; --b-ring: transparent; min-height: 28px; padding: 2px 0; gap: 10px; }
.switch::before {
  content: ""; flex: none; width: 36px; height: 20px; border-radius: 999px;
  background: radial-gradient(circle, var(--w-bg) 7px, transparent 7.5px) left center / 20px 20px no-repeat, var(--w-fill-2);
  transition: background-position 0.22s var(--w-ease), background-color 0.2s;
}
.switch:is([aria-checked="true"], .on)::before { background-position: right center; background-color: var(--w-accent); }

/* Progress and score. .hud is the top line of a quiz: where you are, how far, the score. */
.hud { display: flex; align-items: center; gap: 12px; font-size: 0.8rem; color: var(--w-ink-2); font-variant-numeric: tabular-nums; }
.meter { height: 8px; border-radius: 999px; background: var(--w-fill-2); overflow: hidden; }
.meter > span { display: block; height: 100%; background: var(--w-accent); border-radius: inherit; transition: width 0.45s var(--w-ease); }
.dots { display: flex; align-items: center; gap: 6px; }
.dots > span { width: 8px; height: 8px; border-radius: 999px; background: var(--w-fill-2); transition: background 0.25s, box-shadow 0.25s, width 0.3s var(--w-ease); }
.dots.wide > span { flex: 1; width: auto; height: 6px; }
.dots > span.on { background: var(--w-accent); }
.dots > span.now { background: var(--w-accent); box-shadow: 0 0 0 3px var(--w-accent-soft); }
.dots:not(.wide) > span.now { width: 18px; }
.dots > span.ok { background: var(--w-ok); } .dots > span.bad { background: var(--w-bad); }
.stat { display: grid; gap: 2px; } .stat > small { font-size: 0.75rem; color: var(--w-ink-3); }

/* Bar chart: a .bars of .bar rows: <span>label</span><span class="track"><span style="width: 40%"></span></span><b>4</b>. */
.bars { display: grid; gap: 8px; }
.bar { display: grid; grid-template-columns: minmax(56px, max-content) 1fr minmax(2ch, max-content); align-items: center; gap: 10px; font-size: 0.85rem; }
.bar > .track { height: 10px; border-radius: 999px; background: var(--w-fill); overflow: hidden; }
.bar > .track > span { display: block; height: 100%; border-radius: inherit; background: var(--hue-ink, var(--w-accent)); transition: width 0.45s var(--w-ease); }
.bar { transition: opacity 0.3s; } .bar.dim { opacity: 0.35; }
.bar > b { font-variant-numeric: tabular-nums; text-align: right; }

/* Sorting into buckets: a .buckets of .bucket (add a .hue-*), each a <header>
   and the .item cards sorted into it so far (.item.wrong for a miss). */
.buckets { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
.bucket { display: grid; align-content: start; gap: 6px; min-height: 64px; padding: 10px; border-radius: 12px; background: var(--hue, var(--w-bg-2)); }
.bucket > header { display: flex; justify-content: space-between; gap: 6px; font-size: 0.78rem; font-weight: 600; color: var(--hue-ink, var(--w-ink-2)); }
.bucket .item { padding: 6px 9px; border-radius: 8px; background: var(--w-bg); font-size: 0.78rem; line-height: 1.35; box-shadow: 0 1px 2px rgba(0,0,0,0.06); animation: w-pop 0.38s var(--w-ease) both; }
.bucket .item.wrong { color: var(--w-ink-2); box-shadow: inset 0 0 0 1.5px var(--w-bad); }

/* A timeline: an ol.timeline of li, .done behind and .on for now. For steppers. */
.timeline { list-style: none; margin: 0; padding: 0; }
.timeline > li { position: relative; padding: 0 0 14px 28px; color: var(--w-ink-3); transition: color 0.25s; }
.timeline > li::before { content: ""; position: absolute; left: 5px; top: 6px; width: 12px; height: 12px; border-radius: 50%; background: var(--w-bg); box-shadow: inset 0 0 0 2px var(--w-line-strong); transition: background 0.25s, box-shadow 0.25s; }
.timeline > li::after { content: ""; position: absolute; left: 10px; top: 22px; bottom: 2px; width: 2px; border-radius: 2px; background: var(--w-line); transition: background 0.25s; }
.timeline > li:last-child { padding-bottom: 0; } .timeline > li:last-child::after { display: none; }
.timeline > li.done { color: var(--w-ink-2); } .timeline > li.done::before { background: var(--w-accent); box-shadow: none; } .timeline > li.done::after { background: var(--w-accent-line); }
.timeline > li.on { color: var(--w-ink); } .timeline > li.on::before { background: var(--w-accent); box-shadow: 0 0 0 4px var(--w-accent-soft); }

/* Diagrams. SVG text and strokes follow the theme; classes on shapes. */
svg { max-width: 100%; height: auto; overflow: visible; }
svg text { fill: var(--w-ink); font-family: inherit; font-size: 12px; }
svg .label-muted { fill: var(--w-ink-3); }
svg .node { fill: var(--w-bg); stroke: var(--w-line-strong); stroke-width: 1.5; transition: fill 0.3s, stroke 0.3s, opacity 0.3s; }
svg .node[class*="hue-"] { fill: var(--hue); stroke: var(--hue-ink); }
svg .node.active { fill: var(--w-accent-soft); stroke: var(--w-accent); stroke-width: 2; }
svg .node.ok { fill: var(--w-ok-soft); stroke: var(--w-ok); } svg .node.bad { fill: var(--w-bad-soft); stroke: var(--w-bad); }
svg .node.dim, svg .edge.dim { opacity: 0.35; }
svg .edge { fill: none; stroke: var(--w-ink-3); stroke-width: 1.5; stroke-linecap: round; transition: stroke 0.3s, opacity 0.3s; }
svg .edge[class*="hue-"] { stroke: var(--hue-ink); }
svg .edge.active { stroke: var(--w-accent); stroke-width: 2; }
svg text[class*="hue-"] { fill: var(--hue-ink); }
svg .arrowhead { fill: var(--w-ink-3); }
svg .fill-accent { fill: var(--w-accent); } svg .fill-soft { fill: var(--w-accent-soft); }
svg .stroke-accent { stroke: var(--w-accent); }

/* Motion. Short, eased, and off for anyone who asked for less. Stagger with
   style="--i: 2" on siblings. An element re-rendered by its expression plays
   its entrance again, which is how to animate "a new one arrived". */
@keyframes w-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes w-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes w-pop { 0% { opacity: 0; transform: scale(0.9); } 70% { transform: scale(1.03); } 100% { opacity: 1; transform: none; } }
@keyframes w-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
@keyframes w-shake { 0%, 100% { transform: none; } 25% { transform: translateX(-4px); } 75% { transform: translateX(4px); } }
@keyframes w-flow { to { stroke-dashoffset: -20; } }
@keyframes w-draw { from { stroke-dashoffset: var(--len, 400); } to { stroke-dashoffset: 0; } }
@keyframes w-ping { from { opacity: 0.7; transform: scale(1); } to { opacity: 0; transform: scale(1.9); } }
@keyframes w-flash { from { background-color: var(--w-accent-soft); } to { background-color: transparent; } }
.fade-in { animation: w-fade 0.35s var(--w-ease) both; animation-delay: calc(var(--i, 0) * 70ms); }
.rise-in { animation: w-rise 0.45s var(--w-ease) both; animation-delay: calc(var(--i, 0) * 70ms); }
.pop-in { animation: w-pop 0.4s var(--w-ease) both; animation-delay: calc(var(--i, 0) * 70ms); }
.pulse { animation: w-pulse 1.4s ease-in-out infinite; }
.shake { animation: w-shake 0.28s ease-in-out 2; }
.flash { animation: w-flash 0.9s var(--w-ease); border-radius: 6px; }
svg .flow { stroke-dasharray: 6 4; animation: w-flow 0.8s linear infinite; }
svg .draw { stroke-dasharray: var(--len, 400); animation: w-draw 0.9s var(--w-ease) both; }
svg .ping { transform-box: fill-box; transform-origin: center; animation: w-ping 0.9s var(--w-ease) both; fill: none; stroke: var(--hue-ink, var(--w-accent)); stroke-width: 2; }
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
  "STYLING. Every widget gets a themed base stylesheet, light and dark, that " +
    "matches the app. Compose its classes; it already draws every state in both " +
    "themes. Your main.css is for layout this widget alone needs. Do not restyle " +
    "button, .choice, .seg or .card there, and never build a palette out of " +
    "currentColor and opacity: that is what makes a widget look like a form.",
  "- Surfaces: .card (.raised, .active, .muted), .tile, .callout (.ok, .warn, .bad), .divider",
  "- Layout: .stack (vertical), .row (wrapping), .split (columns that wrap), .grid (tiles), .center, .spread, .grow",
  "- Text: .eyebrow, .title, .big (a stat), .stat > .big + small, .muted, .faint, .small, .num, .ok, .bad, .warn, .mono",
  "- Buttons: plain button is a filled control; .primary for the one commit action, .accent, " +
    ".ghost, .outline; .sm, .lg, .block. .selected (or aria-pressed=\"true\") while choosing; " +
    ".correct and .wrong once answered. A .seg of buttons is a segmented control, a .tabs of " +
    "buttons is tabs, button.switch[role=switch][aria-checked] is a toggle. Inputs and range " +
    "sliders are styled.",
  "- Asking: a .prompt holds the thing being asked about, one short sentence set large " +
    "(an optional .eyebrow above it, a pre of code below it).",
  "- Answers: .choices of button.choice, each <span class=\"key\">A</span><span>label " +
    "<span class=\"why\">reason, shown after</span></span>. .choices.inline makes an even grid " +
    "of tiles for one-to-three-word labels, each with an optional <small> hint under the label; " +
    "put a .hue-* on a choice to colour its key. After answering: .correct on the right one, " +
    ".wrong on a wrong pick, .dim on the rest. Then one .feedback (.ok, .bad, .warn): " +
    "<span><strong>verdict</strong> the why</span>, and the Next button inside it, last.",
  "- Text budget: a widget is looked at, not read. Prompt one sentence, labels one to three " +
    "words, a why one sentence. Never a paragraph; if it needs one, it belongs in the chat. " +
    "Code always goes in a pre, coloured (see highlight), never inside a sentence or a button.",
  "- Progress: .hud (top line: where, progress, score), .dots > span (.on, .now, .ok, .bad; " +
    ".dots.wide for a segmented bar), .meter > span (set width), .chip (.ok, .bad, .warn, .accent).",
  "- Data: .bars of .bar rows (label, .track > span with a width, value; .dim). Sorting: .buckets " +
    "of .bucket (a header, then .item cards, .item.wrong for a miss).",
  "- Steps: ol.timeline > li (.done, .on).",
  "- Code: pre/code are styled; wrap lines in <span class=\"line\"> (.hl, .add, .del, .dim) and " +
    "colour tokens with .tk-kw, .tk-fn, .tk-str, .tk-num, .tk-op, .tk-com, .tk-note (a comment that points at its line). .kbd for a key.",
  "- Colour for categories: .hue-lav, .hue-sky, .hue-peach, .hue-mint, .hue-butter, .hue-rose " +
    "on a .card, .tile, .chip, .callout, .bucket, .bar, or SVG .node/.edge/text.",
  "- SVG diagrams: class shapes .node (.active, .ok, .bad, .dim), lines .edge (.active, .dim; " +
    "add .flow to animate dashes along it), .arrowhead for marker paths, text is themed; " +
    "circle.ping for a ripple where something just fired. Put a viewBox on the <svg>.",
  "- Motion: .fade-in, .rise-in, .pop-in (stagger siblings with style=\"--i: N\"), .pulse, " +
    ".shake, .flash (a value just changed), svg .draw (set style=\"--len: <path length>\"). " +
    "An element re-rendered by its ${() => ...} plays its entrance again. Reduced motion is handled.",
  "- Reactive attributes: class=\"node ${() => s.on ? 'active' : ''}\" keeps the element, so the " +
    "change transitions. A boolean true renders as an empty attribute: for aria-pressed or " +
    "aria-checked pass String(value), or use a class.",
  "COLOUR. In main.css use the theme variables, never literal colours: --w-ink, --w-ink-2, " +
    "--w-ink-3, --w-bg, --w-bg-2, --w-fill, --w-line, --w-accent, --w-accent-soft, --w-ok(-soft), " +
    "--w-warn(-soft), --w-bad(-soft), and --w-<hue> / --w-<hue>-ink for the six hues. A literal " +
    "#fff or #000 breaks in one of the two themes.",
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
