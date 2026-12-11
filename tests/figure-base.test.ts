import { describe, expect, it } from "vitest";
import { FIGURE_BASE_CSS } from "@/lib/course/figure-base";
import { WIDGET_BASE_CSS } from "@/lib/widgets/theme";

/** The app tokens the widget sheet maps onto its --w-* names. */
function tokensRead(): string[] {
  const host = WIDGET_BASE_CSS.slice(WIDGET_BASE_CSS.indexOf(":host {"), WIDGET_BASE_CSS.indexOf("}"));
  const names = [...host.matchAll(/var\((--[a-z0-9-]+),/g)].map((m) => m[1]!);
  // Fonts and easing are set in the page's body rule or fall back harmlessly;
  // only colours differ between the themes.
  return [...new Set(names)].filter((n) => !/^--(font-|ease|spring)/.test(n));
}

function rule(selector: string): string {
  const at = FIGURE_BASE_CSS.indexOf(`${selector}{`);
  expect(at).toBeGreaterThanOrEqual(0);
  return FIGURE_BASE_CSS.slice(at, FIGURE_BASE_CSS.indexOf("}", at));
}

describe("figure base sheet", () => {
  it("defines every colour the widget sheet reads, in both themes", () => {
    const dark = rule("body");
    const light = rule('body[data-theme="light"]');
    const read = tokensRead();
    expect(read.length).toBeGreaterThan(20);
    expect(read.filter((t) => !dark.includes(`${t}:`))).toEqual([]);
    expect(read.filter((t) => !light.includes(`${t}:`))).toEqual([]);
  });

});
