"use client";

import { useRef, useState } from "react";
import { Island } from "@/components/player/island";
import { Checkpoint } from "@/components/player/checkpoint";
import { LessonProse, type SlidePlan } from "@/components/player/lesson-prose";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { Markdown } from "@/components/markdown";
import type { WidgetEvent } from "@/components/arrow-island";
import type { CheckpointView } from "@/lib/course/checkpoint";

export interface PreviewLesson {
  id: number;
  title: string;
  content: string;
  widgets: { id: string; title: string; source: Record<string, string> }[];
  exercise: { title: string; instructions: string; starterCode: string; graded: boolean } | null;
  checkpoint: CheckpointView | null;
}

const SAMPLE = [
  "You already know how to keep state in a class field. Signals do the same job, but they **tell Angular when they change**, so the screen never goes stale.",
  "",
  "```ts",
  "const count = signal(0);",
  "count.set(1);",
  "console.log(count()); // 1",
  "```",
  "",
  "> [!TIP]",
  "> Read a signal by calling it: `count()`. Forgetting the parentheses is the most common slip.",
  "",
  "## Three kinds of reactive value",
  "",
  ":::cards",
  "### signal",
  "State you write with `set` or `update`.",
  "### computed",
  "A value derived from others, cached until they change.",
  "### effect",
  "Something that happens because state changed.",
  ":::",
  "",
  "## Wiring one up",
  "",
  ":::steps",
  "1. Create the signal in the store.",
  "2. Read it in the template with `count()`.",
  "3. Set it from an event handler.",
  ":::",
  "",
  ":::tabs",
  "### Before",
  "```ts",
  "let count = 0;",
  "increment() { this.count++; }",
  "```",
  "### After",
  "```ts",
  "count = signal(0);",
  "increment() { this.count.update((n) => n + 1); }",
  "```",
  ":::",
  "",
  "> [!WARNING] The classic mistake",
  "> Pushing into an array held by a signal changes nothing the signal can see. Replace the array instead.",
  "",
  "## Try it",
  "",
  "Sort a few cases before you move on.",
  "",
  ":::widget sample-check",
  ":::",
  "",
  ":::recap",
  "- Create a signal and read it by calling it",
  "- Tell signal, computed and effect apart",
  "- Replace arrays instead of mutating them",
  ":::",
].join("\n");

const CHECKPOINT: CheckpointView = {
  phaseTitle: "Signals basics",
  questions: [
    {
      id: "q1",
      question: "What does this print?\n\n```ts\nconst a = signal(2);\nconst b = computed(() => a() * 10);\na.set(3);\nconsole.log(b());\n```",
      options: ["`20`", "`30`", "`undefined`"],
      correct: 1,
      explanation: "`b` recomputes on the next read after `a` changes, so it reads 3 × 10.",
    },
    {
      id: "q2",
      question: "Which one runs code because state changed?",
      options: ["`signal`", "`computed`", "`effect`"],
      correct: 2,
      explanation: "An effect is for side effects; computed only derives a value.",
    },
  ],
};

/** The lesson pieces a learner sees, on sample content, without a session. */
export function LessonPreview({
  widgetSource,
  built,
}: {
  widgetSource: string;
  built: PreviewLesson[] | null;
}) {
  const [at, setAt] = useState(0);
  const lesson = built?.[at];
  const proseRef = useRef<HTMLDivElement>(null);
  const [slides, setSlides] = useState(false);
  const [slide, setSlide] = useState(0);
  const [plan, setPlan] = useState<SlidePlan | null>(null);
  const [last, setLast] = useState<WidgetEvent | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const go = (to: number) => setSlide(Math.min(Math.max(to, 0), (plan?.count ?? 1) - 1));

  return (
    <main className="tone-sky" style={{ maxWidth: 820, margin: "0 auto", padding: "40px 24px 80px" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24 }}>
        <div style={{ flex: 1 }}>
          <h1 style={{ margin: 0, fontSize: "var(--t-h3)" }}>Lesson blocks</h1>
          <p style={{ margin: "4px 0 0", color: "var(--ink-2)", fontSize: "var(--t-sm)" }}>
            Every lesson block, a course widget placed inline, slides and a checkpoint. Development only.
          </p>
        </div>
        <button type="button" className="ui-btn ghost sm" onClick={() => { setSlides((s) => !s); setSlide(0); }}>
          {slides ? "Page" : "Slides"}
        </button>
        {slides && plan && (
          <span style={{ fontSize: "var(--t-xs)", color: "var(--ink-2)" }}>
            <button type="button" className="ui-btn ghost sm" onClick={() => go(slide - 1)}>Back</button>{" "}
            {slide + 1}/{plan.count} {plan.titles[slide]}{" "}
            <button type="button" className="ui-btn ghost sm" onClick={() => go(slide + 1)}>Next</button>
          </span>
        )}
        <ThemeToggle />
      </header>
      {built && (
        <nav style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 24 }}>
          {built.map((l, i) => (
            <button
              key={l.id}
              type="button"
              className={`ui-btn sm ${i === at ? "primary" : "ghost"}`}
              onClick={() => {
                setAt(i);
                setSlide(0);
                setLast(null);
              }}
            >
              {l.id}. {l.title}
            </button>
          ))}
        </nav>
      )}
      <LessonProse
        key={lesson?.id ?? "sample"}
        content={lesson?.content ?? SAMPLE}
        proseRef={proseRef}
        slides={slides}
        slide={slide}
        onPlan={setPlan}
        onSwipe={(d) => go(slide + d)}
        renderWidget={(id) => {
          const w = lesson?.widgets.find((x) => x.id === id);
          if (w) {
            return (
              <Island
                kind="course"
                title={w.title}
                label="Part of this lesson"
                source={w.source}
                context={{ lessonTitle: lesson!.title }}
                onEvent={setLast}
                foot={last ? `Sent ${last.type}: ${JSON.stringify(last.data).slice(0, 200)}` : "Try it. Your answer stays here unless you share it."}
              />
            );
          }
          return id === "sample-check" ? (
            <Island
              kind="course"
              title="Sort the cases"
              label="Part of this lesson"
              source={{ "main.ts": widgetSource }}
              context={{ lessonTitle: "Preview" }}
              onEvent={setLast}
              foot={last ? `Sent ${last.type}` : "Try it. Your answer stays here unless you share it."}
            />
          ) : null;
        }}
      />
      {lesson?.exercise && (
        <section style={{ marginTop: 28, padding: 18, borderRadius: 16, boxShadow: "inset 0 0 0 1px var(--line)" }}>
          <strong>
            Exercise: {lesson.exercise.title} ({lesson.exercise.graded ? "graded by tests" : "not graded"})
          </strong>
          <div className="play-prose">
            <Markdown>{lesson.exercise.instructions}</Markdown>
          </div>
          <pre style={{ fontSize: 12.5, overflow: "auto" }}>{lesson.exercise.starterCode}</pre>
        </section>
      )}
      {(built ? lesson?.checkpoint : CHECKPOINT) && (
        <Checkpoint key={`ck-${at}`} checkpoint={(built ? lesson!.checkpoint : CHECKPOINT)!} onAskTutor={setAsked} />
      )}
      {asked && <p style={{ fontSize: "var(--t-xs)", color: "var(--ink-2)" }}>Would ask: {asked}</p>}
    </main>
  );
}
