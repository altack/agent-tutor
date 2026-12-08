import { describe, expect, it } from "vitest";
// Imported by path: the package exports only its entry point. The import
// itself is the first assertion: without patches/@arrow-js__sandbox@1.0.6.patch
// applied, none of these names exist and this file fails to load.
import {
  BLOCKED_TAGS,
  allowAttribute,
  svgTagName,
} from "../node_modules/@arrow-js/sandbox/src/host/renderer";

/**
 * What model-authored widget markup may become in the host page.
 *
 * The VM isolates a widget's JavaScript; the markup it renders is built in
 * the real page. Unpatched, a template's `onerror="…"` ran in the window realm,
 * which was verified live: a restored widget logged from the page itself.
 * Every rule here is one of the ways markup executes or navigates.
 */
describe("widget markup policy", () => {
  it("drops every inline event handler, whatever the case", () => {
    for (const name of ["onerror", "onclick", "ONLOAD", "onAnimationEnd", "onpointerdown"]) {
      expect(allowAttribute(name, "console.log(1)"), name).toBe(false);
    }
  });

  it("drops script URLs, including the spellings browsers forgive", () => {
    for (const url of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "  javascript:alert(1)",
      "java\tscript:alert(1)",
      "java\nscript:alert(1)",
      "\u0000javascript:alert(1)",
      "vbscript:msgbox(1)",
      "data:text/html,<script>alert(1)</script>",
      "data:application/javascript,alert(1)",
    ]) {
      expect(allowAttribute("href", url), JSON.stringify(url)).toBe(false);
      expect(allowAttribute("xlink:href", url), JSON.stringify(url)).toBe(false);
    }
    expect(allowAttribute("formaction", "javascript:alert(1)")).toBe(false);
    expect(allowAttribute("src", "javascript:alert(1)")).toBe(false);
  });

  it("stops SMIL from retargeting an href or a handler", () => {
    expect(allowAttribute("attributeName", "href")).toBe(false);
    expect(allowAttribute("attributeName", "xlink:href")).toBe(false);
    expect(allowAttribute("attributeName", "onclick")).toBe(false);
    expect(allowAttribute("to", "javascript:alert(1)")).toBe(false);
    expect(allowAttribute("values", "javascript:alert(1)")).toBe(false);
    // Animating geometry is the point of SMIL, and stays.
    expect(allowAttribute("attributeName", "opacity")).toBe(true);
  });

  it("drops srcdoc outright", () => {
    expect(allowAttribute("srcdoc", "<p>hi</p>")).toBe(false);
  });

  it("keeps everything a widget legitimately needs", () => {
    expect(allowAttribute("class", "card active")).toBe(true);
    expect(allowAttribute("style", "transform: translateX(4px)")).toBe(true);
    expect(allowAttribute("aria-pressed", "true")).toBe(true);
    expect(allowAttribute("href", "https://ngrx.io/guide/signals")).toBe(true);
    expect(allowAttribute("href", "#step-2")).toBe(true);
    expect(allowAttribute("src", "data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(allowAttribute("src", "data:image/svg+xml,<svg/>")).toBe(true);
    expect(allowAttribute("viewBox", "0 0 100 100")).toBe(true);
    expect(allowAttribute("d", "M0 0 L10 10")).toBe(true);
    expect(allowAttribute("disabled", true)).toBe(true);
  });

  it("blocks the elements that execute, load or navigate", () => {
    for (const tag of ["script", "iframe", "object", "embed", "base", "link", "meta"]) {
      expect(BLOCKED_TAGS.has(tag), tag).toBe(true);
    }
    for (const tag of ["div", "svg", "button", "style", "img", "a"]) {
      expect(BLOCKED_TAGS.has(tag), tag).toBe(false);
    }
  });

  it("restores the case of SVG elements the compiler lowercases", () => {
    expect(svgTagName("lineargradient")).toBe("linearGradient");
    expect(svgTagName("clippath")).toBe("clipPath");
    expect(svgTagName("fegaussianblur")).toBe("feGaussianBlur");
    expect(svgTagName("rect")).toBe("rect");
  });
});
