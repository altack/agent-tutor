import { describe, expect, it } from "vitest";
import type { Dossier } from "@/lib/course/repo/dossier";
import { factSheetSource } from "@/lib/course/repo/fact-sheet";

const dossier: Dossier = {
  commit: "abcdef1234567890",
  goal: "Ship a change to billing",
  picked: ["domain", "essentials", "landmarks"],
  sections: {
    domain: {
      summary: "A shop.",
      audience: "developers",
      evidence: [{ path: "README.md", line: 1, quote: "# Shop" }],
      glossary: [{ term: "rule", meaning: "a price change", evidence: [{ path: "src/price.ts", line: 2, quote: "PriceRule" }] }],
    },
    essentials: [
      {
        kind: "warning",
        point: "Prices are times four",
        detail: "Every price goes through the rule.",
        evidence: [
          { path: "src/price.ts", line: 3, quote: "n * 4" },
          { commit: "bd17322a6b65", quote: "Switch to Postgres" },
        ],
      },
    ],
    landmarks: [{ path: "README.md", why: "start here" }],
  },
  questions: ["Why four?"],
  checked: { kept: 3, dropped: 0, examples: [] },
};

describe("the fact sheet", () => {
  it("is a source named for the repository, with every fact's citations", () => {
    const s = factSheetSource(dossier, { uri: "https://git.example/shop.git", title: "shop" });
    expect(s.uri).toBe("https://git.example/shop.git");
    expect(s.title).toBe("Fact sheet: shop");
    const lines = s.text.split("\n");
    expect(lines[0]).toBe("# Fact sheet: shop");
    expect(s.text).toContain('at commit abcdef123456 for this goal: "Ship a change to billing"');
    expect(lines).toEqual(
      expect.arrayContaining([
        "## What it is about",
        "**Summary:** A shop.",
        '- README.md:1: "# Shop"',
        "### Glossary",
        "- **rule**: a price change",
        '  - src/price.ts:2: "PriceRule"',
        "## What the goal needs",
        "- **Prices are times four** (warning): Every price goes through the rule.",
        '  - src/price.ts:3: "n * 4"',
        '  - commit bd17322a6b65: "Switch to Postgres"',
        "## Files to read first",
        "- **`README.md`**: start here",
        "## Not found in the repository",
        "- Why four?",
      ]),
    );
    // Sections come in the dossier's order, not the answer's.
    expect(s.text.indexOf("## What it is about")).toBeLessThan(s.text.indexOf("## What the goal needs"));
  });
});
