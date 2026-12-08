import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  WIDGET_BASE_CSS,
  WIDGET_STYLE_GUIDE,
  usesLiteralColours,
  withTheme,
} from "@/lib/widgets/theme";

describe("literal colours", () => {
  it("spots a widget painting outside the theme", () => {
    expect(usesLiteralColours({ "main.css": ".opt { background: #fff; }" })).toBe(true);
    expect(usesLiteralColours({ "main.css": "a{color:white}" })).toBe(true);
    expect(usesLiteralColours({ "main.ts": 'svg`<rect fill="#5566dd" />`' })).toBe(true);
    expect(usesLiteralColours({ "main.ts": 'html`<p style="color: rgb(0,0,0)">`' })).toBe(true);
  });

  it("leaves a themed widget on the theme", () => {
    expect(usesLiteralColours({ "main.css": ".x { background: var(--w-bg-2); color: var(--w-ink); }" })).toBe(false);
    // An id selector or a hash in a string is not a colour.
    expect(usesLiteralColours({ "main.ts": "const id = '#answer'; location.hash", "main.css": "#q { padding: 4px }" })).toBe(false);
  });

  it("swaps in exactly the light palette globals.css declares", () => {
    const globals = readFileSync("app/globals.css", "utf8");
    const player = readFileSync("app/styles/player.css", "utf8");
    const light = globals.slice(globals.indexOf("/* Light */"), globals.indexOf("--shadow-1"));
    const swap = player.slice(player.indexOf('.widget-host[data-palette="light"] {'));
    const swapBlock = swap.slice(0, swap.indexOf("}"));
    const decls = (s: string) => [...s.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => `${m[1]}:${m[2]}`);
    expect(decls(swapBlock)).toEqual(decls(light));
  });
});

describe("the widget base sheet", () => {
  it("goes in as main.css when the widget has none", () => {
    const out = withTheme({ "main.ts": "x" });
    expect(out["main.ts"]).toBe("x");
    expect(out["main.css"]).toBe(WIDGET_BASE_CSS);
  });

  it("comes before the widget's own CSS, so the widget's wins", () => {
    const out = withTheme({ "main.ts": "x", "main.css": ".mine { color: red }" });
    const css = out["main.css"]!;
    expect(css.startsWith(WIDGET_BASE_CSS)).toBe(true);
    expect(css.endsWith(".mine { color: red }")).toBe(true);
  });

  it("never sets a button background without a colour", () => {
    // The bug it exists for: white ink on a white button under the dark theme.
    for (const rule of WIDGET_BASE_CSS.matchAll(/(^|\})\s*([^{}]*button[^{}]*)\{([^}]*)\}/g)) {
      const body = rule[3]!;
      if (/background:\s*var\(--w-(bg|accent)/.test(body) && !/\.seg|\[aria-pressed|\.selected|\.correct|\.wrong|:hover/.test(rule[2]!)) {
        expect(body, rule[2]).toMatch(/(^|;)\s*color:/);
      }
    }
  });

  it("draws colour only from theme variables", () => {
    // Literal colours are allowed as token fallbacks and in shadows only.
    const withoutFallbacks = WIDGET_BASE_CSS.replace(/var\(--[\w-]+,\s*[^)]*\)\)?/g, "")
      .replace(/box-shadow:[^;]+;/g, "");
    expect(withoutFallbacks).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it("documents every class it tells the tutor about", () => {
    for (const cls of [".card", ".callout", ".seg", ".node", ".edge", ".flow", ".rise-in", ".chip", ".meter"]) {
      expect(WIDGET_STYLE_GUIDE).toContain(cls);
      expect(WIDGET_BASE_CSS).toContain(cls);
    }
  });
});
