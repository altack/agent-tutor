import { describe, expect, it } from "vitest";
import { highlightHtml, highlightLines, type CodeLine } from "@/lib/code/highlight";

/** The tokens of one kind, in order. */
const kinds = (lines: CodeLine[], kind: string) =>
  lines.flat().filter(([k]) => k === kind).map(([, t]) => t);

describe("highlight", () => {
  it("tells TypeScript apart", () => {
    const lines = highlightLines(
      "@Component({})\nexport class Search {\n  // query text\n  query = signal('');\n  n = 42;\n}",
      "ts",
    );
    expect(kinds(lines, "kw")).toEqual(["export", "class"]);
    expect(kinds(lines, "fn")).toEqual(["@Component", "signal"]);
    expect(kinds(lines, "type")).toEqual(["Search"]);
    expect(kinds(lines, "com")).toEqual(["// query text"]);
    expect(kinds(lines, "str")).toEqual(["''"]);
    expect(kinds(lines, "num")).toEqual(["42"]);
  });

  it("draws a comment that points at its line as a note", () => {
    const lines = highlightLines(
      "count.set(5); // 👈 a new value\nx(); // <- this one\ny(); // plain\nz(); // a <-- b",
      "ts",
    );
    expect(kinds(lines, "note")).toEqual(["// 👈 a new value", "// <- this one"]);
    expect(kinds(lines, "com")).toEqual(["// plain", "// a <-- b"]);
    expect(highlightHtml("# 👈 here", "bash")).toBe('<span class="tk-note"># 👈 here</span>');
  });

  it("keeps every character, line for line", () => {
    const code = "const a = `x\n${b}`; /* two\nlines */ f(1)\r\nz";
    const lines = highlightLines(code, "ts");
    expect(lines.map((l) => l.map(([, t]) => t).join("")).join("\n")).toBe(code.replace(/\r\n/g, "\n"));
    expect(lines).toHaveLength(4);
  });

  it("reads an Angular template without taking apostrophes for strings", () => {
    const lines = highlightLines('<button (click)="save()" [disabled]="busy">Don\'t</button>', "html");
    expect(kinds(lines, "tag")).toEqual(["<button", ">", "</button", ">"]);
    expect(kinds(lines, "attr")).toEqual(["(click)", "[disabled]"]);
    expect(kinds(lines, "str")).toEqual(['"save()"', '"busy"']);
  });

  it("leaves plain text alone and escapes HTML", () => {
    expect(highlightLines("if x then", "text")).toEqual([[["", "if x then"]]]);
    expect(highlightHtml("a < b && '<i>'", "ts")).toBe(
      'a <span class="tk-op">&lt;</span> b <span class="tk-op">&amp;&amp;</span> <span class="tk-str">\'&lt;i&gt;\'</span>',
    );
  });

  it("colours shell comments and variables", () => {
    const lines = highlightLines("# install\npnpm add $PKG", "bash");
    expect(kinds(lines, "com")).toEqual(["# install"]);
    expect(kinds(lines, "op")).toEqual(["$PKG"]);
  });
});
