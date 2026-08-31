import { describe, expect, it } from "vitest";
import { WIDGET_RECIPES, renderRecipes } from "@/lib/tutor/recipes";

/**
 * The recipes are source the tutor is told to start from, so a mistake here
 * ships a broken island to a learner rather than failing a build. Both rules
 * below have already done exactly that once: the first widget written against
 * this code used `.key()` on a template, which is valid @arrow-js/core and
 * absent from the VM, and threw at mount.
 *
 * This asserts the surface, not the behaviour — mounting needs QuickJS and a
 * browser. What it can prove is that nothing here reaches for something the
 * runtime does not have.
 */

/** Exactly what `@arrow-js/sandbox`'s in-VM core re-exports. No `computed`. */
const RUNTIME_EXPORTS = new Set([
  "component",
  "html",
  "nextTick",
  "onCleanup",
  "pick",
  "reactive",
  "svg",
  "watch",
]);

describe("widget recipes", () => {
  it("ships the four documented shapes", () => {
    expect(WIDGET_RECIPES.map((r) => r.name)).toEqual([
      "multiple_choice",
      "comparison",
      "stepper",
      "live_demo",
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
          // 'host-bridge:tutor' is the host bridge, not the Arrow core, and it
          // exposes exactly one function.
          if (from === "host-bridge:tutor") {
            expect(names.trim()).toBe("getContext");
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

      it("keeps reactive expressions out of attribute values", () => {
        // The convention the recipes hold to: a dynamic attribute would need
        // reactive attribute binding, which nothing here has proven mounts.
        // Re-render the element from an enclosing expression instead.
        expect(recipe.source).not.toMatch(/\s(?!@)[a-z-]+="\$\{\s*\(\s*\)\s*=>/);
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
    // It is a tool RESULT, not part of the cached prefix — but a result the
    // tutor pulls mid-session still lands in the history it pays for.
    expect(renderRecipes().length).toBeLessThan(12_000);
  });
});
