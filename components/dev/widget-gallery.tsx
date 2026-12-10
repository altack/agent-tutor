"use client";

import { useState } from "react";
import { Island } from "@/components/player/island";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import type { WidgetEvent } from "@/components/arrow-island";

/**
 * Every widget recipe, mounted for real: the same island, sandbox and theme a
 * learner gets, without a tutor turn. What each one sends is shown under it.
 */
export function WidgetGallery({ recipes }: { recipes: { name: string; when: string; source: string }[] }) {
  return (
    <main className="tone-lav" style={{ maxWidth: 760, margin: "0 auto", padding: "40px 20px 80px" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
        <div style={{ flex: 1 }}>
          <h1 style={{ margin: 0, fontSize: "var(--t-h3)" }}>Widget recipes</h1>
          <p style={{ margin: "4px 0 0", color: "var(--ink-2)", fontSize: "var(--t-sm)" }}>
            What the tutor starts from (lib/tutor/recipes.ts), mounted in the real sandbox. Development only.
          </p>
        </div>
        <ThemeToggle />
      </header>
      <div style={{ display: "grid", gap: 28 }}>
        {recipes.map((r) => (
          <Recipe key={r.name} {...r} />
        ))}
      </div>
    </main>
  );
}

function Recipe({ name, when, source }: { name: string; when: string; source: string }) {
  const [last, setLast] = useState<WidgetEvent | null>(null);
  return (
    <div>
      <p style={{ margin: "0 0 8px", color: "var(--ink-2)", fontSize: "var(--t-xs)" }}>{when}</p>
      <Island
        kind="tutor"
        title={name}
        label="Recipe"
        source={{ "main.ts": source }}
        context={{ lessonTitle: "Recipe preview" }}
        onEvent={setLast}
        foot={last ? `Sent ${last.type}: ${JSON.stringify(last.data)}` : "Sends nothing yet."}
      />
    </div>
  );
}
