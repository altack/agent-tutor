/**
 * `Markdown` on the server.
 *
 * DOMPurify has no `sanitize` without a DOM, and calling it during SSR 500'd
 * `/learn` for every learner with a tutor reply in their history. The server
 * render has to (a) not throw and (b) never emit the markdown's HTML, because
 * nothing on the server can sanitize it.
 */
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "@/components/markdown";

const render = (source: string) => renderToString(createElement(Markdown, null, source));

describe("Markdown under server rendering", () => {
  it("renders instead of throwing", () => {
    expect(() => render("**bold** and `code`")).not.toThrow();
  });

  it("emits the source as text, not as parsed HTML", () => {
    const html = render("# Heading\n\n**bold**");
    expect(html).toContain("# Heading");
    expect(html).not.toContain("<h1");
    expect(html).not.toContain("<strong>");
  });

  it("escapes HTML in the source rather than passing it through", () => {
    const html = render('hi <img src=x onerror="alert(1)"> <script>alert(2)</script>');
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;img");
  });
});
