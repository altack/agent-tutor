import { describe, expect, it } from "vitest";
import { WIDGET_RECIPES, recipesStale, renderRecipes } from "@/lib/tutor/recipes";
import { WIDGET_BASE_CSS } from "@/lib/widgets/theme";
import { RUNTIME_EXPORTS, classTokens, widgetProblems, widgetSyntaxError } from "@/lib/widgets/validate";

/**
 * The recipes are source the tutor is told to start from, so a mistake here
 * ships a broken island to a learner rather than failing a build. Both rules
 * below have already done exactly that once: the first widget written against
 * this code used `.key()` on a template, which is valid @arrow-js/core and
 * absent from the VM, and threw at mount.
 *
 * This asserts the surface, not the behaviour: mounting needs QuickJS and a
 * browser (/dev/widgets mounts every recipe, for a look). What it can prove is
 * that nothing here reaches for something the runtime does not have, and that
 * every class a recipe names is one the base sheet draws.
 */

describe("widget recipes", () => {
  it("ships the six documented shapes", () => {
    expect(WIDGET_RECIPES.map((r) => r.name)).toEqual([
      "multiple_choice",
      "comparison",
      "stepper",
      "live_demo",
      "sort_rounds",
      "diagram",
    ]);
  });

  for (const recipe of WIDGET_RECIPES) {
    describe(recipe.name, () => {
      it("imports only what the VM exports", () => {
        const imports = [
          ...recipe.source.matchAll(/import\s*\{([^}]+)\}\s*from\s*'([^']+)'/g),
        ];
        expect(imports.length).toBeGreaterThan(0);

        for (const [, names, from] of imports) {
          // 'host-bridge:tutor' is the host bridge, not the Arrow core: the
          // functions arrow-island.tsx hands the VM, and nothing else.
          if (from === "host-bridge:tutor") {
            for (const name of names.split(",").map((n) => n.trim())) {
              expect(["getContext", "highlight"]).toContain(name);
            }
            continue;
          }
          expect(from).toBe("@arrow-js/core");
          for (const name of names.split(",").map((n) => n.trim())) {
            expect(RUNTIME_EXPORTS.has(name), `${name} is not in the VM runtime`).toBe(
              true,
            );
          }
        }
      });

      it("does not use computed()", () => {
        // There is no computed() in this runtime. Derivation is a plain
        // function called from the template.
        expect(recipe.source).not.toMatch(/\bcomputed\s*\(/);
      });

      it("does not call .key() on a template", () => {
        // Valid in the published library, absent here, and it throws at mount
        // rather than degrading.
        expect(recipe.source).not.toMatch(/\.key\s*\(/);
      });

      it("does not import output — it is a VM global", () => {
        expect(recipe.source).toMatch(/\boutput\s*\(/);
        expect(recipe.source).not.toMatch(/import[^\n]*\boutput\b/);
      });

      it("default-exports a template", () => {
        expect(recipe.source).toMatch(/export default html`/);
      });

      it("names only classes the base sheet draws", () => {
        // The tutor copies recipes. The first ones used private class names
        // with no CSS behind them, and the widgets written from them came out
        // as bare buttons with no visible selected state.
        const tokens = classTokens(recipe.source);
        expect(tokens.length).toBeGreaterThan(5);
        for (const token of tokens) {
          expect(WIDGET_BASE_CSS, `.${token}`).toMatch(new RegExp(`\\.${token}(?![\\w-])`));
        }
      });

      it("meets every rule a course widget is held to", async () => {
        // The builder's widget pass checks its widgets with the same function,
        // and the recipes are what it is shown.
        expect(widgetProblems(recipe.source, { strict: true })).toEqual([]);
        expect(await widgetSyntaxError(recipe.source)).toBeNull();
      });

      it("passes a string to aria state, never a bare boolean", () => {
        // The host writes a true attribute as "", which [aria-checked="true"]
        // does not match.
        expect(recipe.source).not.toMatch(/aria-[a-z]+="\$\{\s*\(\)\s*=>(?!\s*String\()/);
      });
    });
  }

  it("renders every recipe into the tool result", () => {
    const rendered = renderRecipes();
    for (const recipe of WIDGET_RECIPES) {
      expect(rendered).toContain(`## ${recipe.name}`);
      expect(rendered).toContain(recipe.source);
    }
  });

  it("stays small enough to be worth pulling on demand", () => {
    // It is a tool RESULT, not part of the cached prefix, but a result the
    // tutor pulls mid-session still lands in the history it pays for: about
    // 5k tokens, once, then read from cache. Six shapes that look finished
    // are worth that; a seventh should replace one.
    expect(renderRecipes().length).toBeLessThan(24_000);
  });
});

describe("recipesStale", () => {
  const result = (content: string) => ({
    role: "user" as const,
    content: [{ type: "tool_result" as const, tool_use_id: "t", content }],
  });
  const OLD = "Four tested widget shapes for this runtime. Adapt one...";

  it("is false for a session that never read the recipes", () => {
    expect(recipesStale([{ role: "user", content: "hi" }, result("some other tool output")])).toBe(false);
  });

  it("is true when only an older version was read", () => {
    expect(recipesStale([result(OLD)])).toBe(true);
  });

  it("is false once the current version has been read", () => {
    expect(recipesStale([result(OLD), result(renderRecipes())])).toBe(false);
    expect(
      recipesStale([{ role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: [{ type: "text", text: renderRecipes() }] }] }]),
    ).toBe(false);
  });
});

describe("widgetProblems", () => {
  const ok = [
    "import { html, reactive } from '@arrow-js/core'",
    "const s = reactive({ n: 0 })",
    "export default html`<div class=\"card\"><button class=\"choice\" @click=\"${() => output({ type: 'answer', data: s.n })}\">Go</button></div>`",
  ].join("\n");

  it("passes a minimal widget", () => {
    expect(widgetProblems(ok, { strict: true })).toEqual([]);
  });

  it("names what a model reaches for and the runtime lacks", () => {
    const bad = ok
      .replace("html, reactive", "html, reactive, computed")
      .replace('class="card"', 'class="card my-card" style="color: #f00"');
    const problems = widgetProblems(bad, { strict: true });
    expect(problems.join("\n")).toMatch(/computed is not in the VM/);
    expect(problems.join("\n")).toMatch(/literal colours/);
    expect(problems.join("\n")).toMatch(/my-card/);
  });

  it("finds a syntax error", async () => {
    expect(await widgetSyntaxError("const = 1")).toMatch(/line 1/);
  });
});
