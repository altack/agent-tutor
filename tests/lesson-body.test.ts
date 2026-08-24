import { describe, expect, it } from "vitest";
import { stripRedundantTitle } from "@/lib/course/lesson-body";

describe("stripRedundantTitle", () => {
  const title = "linkedSignal() — dependent state with reset";

  it("drops a leading h1 that repeats the title", () => {
    const body = `# ${title}\n\nSome prose.`;
    expect(stripRedundantTitle(body, title)).toBe("Some prose.");
  });

  it("drops it through a 'Lesson N —' prefix, which is how the seed wrote them", () => {
    const body = `# Lesson 2 — ${title}\n\nSome prose.`;
    expect(stripRedundantTitle(body, title)).toBe("Some prose.");
  });

  it("keeps a leading h1 that is a real section heading", () => {
    const body = "# Core Signal APIs\n\nSome prose.";
    expect(stripRedundantTitle(body, title)).toBe(body);
  });

  it("keeps a leading h2, even when it repeats the title", () => {
    // Only an h1 competes with the pane's own h1. An h2 is the author
    // structuring their body, and removing it would reshape the document.
    const body = `## ${title}\n\nSome prose.`;
    expect(stripRedundantTitle(body, title)).toBe(body);
  });

  it("only touches the first heading, never a later one", () => {
    const body = `Intro line.\n\n# ${title}\n\nMore.`;
    expect(stripRedundantTitle(body, title)).toBe(body);
  });

  it("tolerates leading blank lines and odd spacing", () => {
    const body = `\n\n#   Lesson  2  —  ${title}  \n\n\nSome prose.`;
    expect(stripRedundantTitle(body, title)).toBe("Some prose.");
  });

  it("leaves a body that never had a heading alone", () => {
    expect(stripRedundantTitle("Just prose.", title)).toBe("Just prose.");
    expect(stripRedundantTitle("", title)).toBe("");
  });

  it("does not mistake a code fence comment for a heading", () => {
    const body = "```py\n# not a heading\n```";
    expect(stripRedundantTitle(body, title)).toBe(body);
  });
});
