/**
 * Seed course — NgRx SignalStore, built by hand from `learn-signal-store`.
 *
 * Phase 0 deliverable: a snapshot generated manually from real source material,
 * so the whole stack below it (snapshot manager, pinning, prompt layering,
 * session loop) has something true to run against before the Course Builder
 * Agent exists. Appendix B is the eventual replacement: the same 35 lessons,
 * produced by the builder from the same sources, as validation that the builder
 * matches what a person did by hand.
 *
 * Usage:
 * Not wired to a pnpm script: it needs `learn-signal-store`, which is not part
 * of this repo, so it is not something a fresh checkout can run. Invoke it
 * directly when those sources are on disk:
 *
 *   tsx --env-file-if-exists=.env scripts/seed-course.ts [path-to-learn-signal-store]
 *   tsx --env-file-if-exists=.env scripts/seed-course.ts --dry-run
 */
process.env.AGENT_TUTOR_ROLE = "builder";

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type {
  Lesson,
  Phase,
  SourceEntry,
} from "../lib/course/types";

const COURSE_ID = "11111111-1111-4111-8111-111111111111";
const CREATOR_ID = "22222222-2222-4222-8222-222222222222";
// 1.1.0: the exercises are graded — testCode, solutionCode, and an image that
// can run them.
const VERSION = "1.1.0";

/**
 * The image built from grader/images/ngrx-signals by `pnpm grader:image`.
 * Course-specific and deliberately not GRADER_IMAGE: that is the default for
 * builder-made courses, and a stock Node image cannot import @ngrx/signals
 * with the network off.
 */
const HARNESS_IMAGE = "agent-tutor/grader-ngrx-signals:20";

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");

// Sibling checkout by default — the layout the README assumes. Override with
// SEED_SOURCE_ROOT or a positional argument when it lives elsewhere, which it
// does whenever the repo is cloned onto a different filesystem than the sources.
const SOURCE_ROOT = path.resolve(
  args.find((a) => !a.startsWith("--")) ??
    process.env.SEED_SOURCE_ROOT ??
    "../learn-signal-store",
);

interface LessonSpec {
  id: number;
  title: string;
  minutes: number;
  objectives: string[];
  /** Source file, relative to the learn-signal-store root. */
  file: string;
  /**
   * Heading text to slice out (## or ###), matched case-insensitively on a
   * prefix. Omit to take the whole file.
   */
  sections?: string[];
  extraFiles?: string[];
}

interface PhaseSpec {
  id: string;
  title: string;
  lessons: LessonSpec[];
}

const CURRICULUM: PhaseSpec[] = [
  {
    id: "0",
    title: "Angular Foundations",
    lessons: [
      {
        id: 1,
        title: "Angular Signals core — signal(), computed(), effect()",
        minutes: 25,
        objectives: [
          "Create writable state with signal() and read it as a function call",
          "Derive state with computed() and know when it re-evaluates",
          "Use effect() for side effects, and know when not to",
        ],
        file: "angular-signals/index.md",
        sections: ["Core Signal APIs", "Signal Equality", "Untracked Reads"],
      },
      {
        id: 2,
        title: "linkedSignal() — dependent state with reset",
        minutes: 20,
        objectives: [
          "Explain why linkedSignal() exists where computed() cannot help",
          "Write a linkedSignal with a source and a computation",
          "Connect it to withLinkedState, which lesson 21 builds on",
        ],
        file: "angular-signals/index.md",
        sections: ["linkedSignal() - Dependent State with Reset"],
      },
      {
        id: 3,
        title: "RxJS interop — toSignal(), toObservable()",
        minutes: 20,
        objectives: [
          "Convert an Observable to a Signal and handle the initial value",
          "Convert a Signal to an Observable and know what triggers emission",
          "Choose between the two rather than reaching for both",
        ],
        file: "angular-signals/index.md",
        sections: ["RxJS Interop"],
      },
      {
        id: 4,
        title: "resource() — async data fetching with signals",
        minutes: 25,
        objectives: [
          "Load async data with resource() and read its status",
          "Understand reloading and request cancellation",
        ],
        file: "angular-signals/references/signal-patterns.md",
        sections: ["Resource API"],
      },
      {
        id: 5,
        title: "Signal patterns in practice",
        minutes: 30,
        objectives: [
          "Model component state, service state and form state with signals",
          "Apply an optimistic update and roll it back",
        ],
        file: "angular-signals/references/signal-patterns.md",
        sections: ["Form State with Signals", "Async Operations", "Signal Debugging"],
        extraFiles: ["angular-signals/index.md"],
      },
      {
        id: 6,
        title: "Angular routing with signals",
        minutes: 30,
        objectives: [
          "Take route params as input() signals",
          "Write a functional guard with inject()",
          "Lazy-load a route and resolve data for it",
        ],
        file: "angular-router/index.md",
        sections: ["Route Parameters", "Functional Guards", "Lazy Loading", "Resolvers"],
      },
      {
        id: 7,
        title: "Advanced routing — auth flow, breadcrumbs, preloading",
        minutes: 30,
        objectives: [
          "Build a redirect-after-login flow",
          "Derive breadcrumbs from route data",
          "Choose a preloading strategy deliberately",
        ],
        file: "angular-router/references/routing-patterns.md",
        sections: ["Authentication Flow", "Breadcrumbs", "Preloading Strategies", "Modal Routes"],
      },
      {
        id: 8,
        title: "HTTP & data fetching — httpResource(), HttpClient, interceptors",
        minutes: 30,
        objectives: [
          "Fetch with httpResource() and read its built-in loading state",
          "Know when HttpClient is the right tool instead",
          "Write a functional interceptor",
        ],
        file: "angular-http/index.md",
        sections: [
          "httpResource() - Signal-Based HTTP",
          "resource() - Generic Async Data",
          "HttpClient - Traditional Approach",
          "Interceptors",
        ],
      },
      {
        id: 9,
        title: "Advanced HTTP — service layer, caching, pagination, cancellation",
        minutes: 30,
        objectives: [
          "Structure a service layer over HttpClient",
          "Cache responses and invalidate them",
          "Cancel an in-flight request when the input changes",
        ],
        file: "angular-http/references/http-patterns.md",
        sections: [
          "Service Layer Pattern",
          "Caching Strategies",
          "Pagination",
          "Request Cancellation",
        ],
      },
    ],
  },
  {
    id: "1",
    title: "NgRx Signals Foundations",
    lessons: [
      {
        id: 10,
        title: "What @ngrx/signals is, and how it differs from @ngrx/store",
        minutes: 15,
        objectives: [
          "Place SignalStore against the Actions/Reducers/Effects/Selectors model",
          "Install the package and know what each entry point contains",
        ],
        file: "index.md",
        extraFiles: ["install.md"],
      },
      {
        id: 11,
        title: "signalState — lightweight state in a component",
        minutes: 25,
        objectives: [
          "Create a signalState and read its DeepSignals",
          "Update it with patchState",
        ],
        file: "signal-state.md",
        sections: ["Creating a SignalState", "Updating State", "Usage"],
      },
      {
        id: 12,
        title: "Custom state updaters and DeepSignals",
        minutes: 20,
        objectives: [
          "Write a standalone, reusable updater function",
          "Explain why updaters live outside the store",
        ],
        file: "signal-state.md",
        sections: ["Custom State Updaters"],
      },
      {
        id: 13,
        title: "deepComputed — derived DeepSignals",
        minutes: 15,
        objectives: [
          "Derive a nested signal tree with deepComputed",
          "Know when a plain computed is enough",
        ],
        file: "deep-computed.md",
      },
    ],
  },
  {
    id: "2",
    title: "The SignalStore",
    lessons: [
      {
        id: 14,
        title: "Creating a SignalStore with signalStore + withState",
        minutes: 25,
        objectives: [
          "Define a store with withState",
          "Read state from a component",
        ],
        file: "signal-store/index.md",
        sections: ["Creating a Store", "Reading State"],
      },
      {
        id: 15,
        title: "Providing and injecting — component-level vs root",
        minutes: 20,
        objectives: [
          "Choose between providedIn: 'root' and component providers",
          "Understand the lifetime each choice implies",
        ],
        file: "signal-store/index.md",
        sections: ["Providing and Injecting the Store"],
      },
      {
        id: 16,
        title: "withComputed — derived state",
        minutes: 20,
        objectives: [
          "Add derived signals with withComputed",
          "Keep derivations pure",
        ],
        file: "signal-store/index.md",
        sections: ["Defining Store Properties"],
      },
      {
        id: 17,
        title: "withMethods — state updates and async operations",
        minutes: 30,
        objectives: [
          "Add methods with withMethods and inject dependencies",
          "Update state immutably with patchState",
        ],
        file: "signal-store/index.md",
        sections: ["Defining Store Methods"],
      },
      {
        id: 18,
        title: "Putting it all together — a complete store",
        minutes: 35,
        objectives: [
          "Assemble state, computed and methods into one working store",
          "Wire it to a component",
        ],
        file: "signal-store/index.md",
        sections: ["Putting It All Together"],
      },
    ],
  },
  {
    id: "3",
    title: "Store Features",
    lessons: [
      {
        id: 19,
        title: "withProps — custom properties and dependency grouping",
        minutes: 20,
        objectives: ["Expose non-state properties", "Group injected dependencies"],
        file: "signal-store/custom-store-properties.md",
      },
      {
        id: 20,
        title: "withHooks — onInit and onDestroy",
        minutes: 20,
        objectives: ["Run setup on init", "Clean up on destroy"],
        file: "signal-store/lifecycle-hooks.md",
      },
      {
        id: 21,
        title: "withLinkedState — dependent state slices",
        minutes: 25,
        objectives: [
          "Derive a state slice that resets when its source changes",
          "Connect this back to linkedSignal from lesson 2",
        ],
        file: "signal-store/linked-state.md",
      },
      {
        id: 22,
        title: "Private store members",
        minutes: 15,
        objectives: [
          "Mark members private with the _ prefix",
          "Know what stays visible to the template",
        ],
        file: "signal-store/private-store-members.md",
      },
      {
        id: 23,
        title: "State tracking — getState and watchState",
        minutes: 20,
        objectives: ["Read a snapshot with getState", "Observe changes with watchState"],
        file: "signal-store/state-tracking.md",
      },
    ],
  },
  {
    id: "4",
    title: "Side Effects",
    lessons: [
      {
        id: 24,
        title: "signalMethod — side effects without RxJS",
        minutes: 25,
        objectives: [
          "Create a signalMethod and call it with a value or a signal",
          "Understand its cleanup semantics",
        ],
        file: "signal-method.md",
      },
      {
        id: 25,
        title: "rxMethod — side effects with RxJS operators",
        minutes: 30,
        objectives: [
          "Create an rxMethod with a pipeline",
          "Use switchMap, debounce and tapResponse correctly",
        ],
        file: "rxjs-integration.md",
      },
      {
        id: 26,
        title: "signalMethod vs rxMethod vs httpResource vs async methods",
        minutes: 25,
        objectives: ["Pick the right effect primitive for a given requirement"],
        file: "rxjs-integration.md",
        extraFiles: ["signal-method.md", "angular-http/index.md"],
      },
      {
        id: 27,
        title: "Connecting stores to routes and HTTP",
        minutes: 30,
        objectives: [
          "Feed a route param signal straight into an rxMethod",
          "Choose httpResource or rxMethod for a given API call",
        ],
        file: "angular-router/index.md",
        sections: ["Route Parameters"],
        extraFiles: ["rxjs-integration.md", "angular-http/index.md"],
      },
    ],
  },
  {
    id: "5",
    title: "Plugins",
    lessons: [
      {
        id: 28,
        title: "Entity management — withEntities and entity updaters",
        minutes: 35,
        objectives: [
          "Manage a collection with withEntities",
          "Use the entity updaters",
          "Work with named collections",
        ],
        file: "signal-store/entity-management.md",
      },
      {
        id: 29,
        title: "Custom store features — signalStoreFeature and withFeature",
        minutes: 30,
        objectives: [
          "Extract a reusable feature",
          "Type a feature's input and output",
        ],
        file: "signal-store/custom-store-features.md",
      },
      {
        id: 30,
        title: "Events plugin — Flux-style architecture",
        minutes: 35,
        objectives: [
          "Define events with event() and eventGroup()",
          "Handle them with withReducer and withEventHandlers",
          "Dispatch through the Dispatcher",
        ],
        file: "signal-store/events.md",
        sections: [
          "Defining Event Creators",
          "Defining State Transitions",
          "Defining Event Handlers",
          "Dispatching Events",
        ],
      },
      {
        id: 31,
        title: "Scoped events and inter-store coordination",
        minutes: 25,
        objectives: [
          "Scope events to a feature",
          "Coordinate two stores without coupling them",
        ],
        file: "signal-store/events.md",
        sections: ["Scoped Events", "Reading State"],
      },
    ],
  },
  {
    id: "6",
    title: "Testing & Mastery",
    lessons: [
      {
        id: 32,
        title: "Testing stores — TestBed, unprotected, mocking dependencies",
        minutes: 30,
        objectives: [
          "Test a store through TestBed",
          "Use the unprotected helper to set state directly",
        ],
        file: "signal-store/testing.md",
        sections: [
          "Guiding principles",
          "Testing SignalStores with Different Scopes",
          "Testing SignalStore Members",
          "The `unprotected` Helper",
        ],
      },
      {
        id: 33,
        title: "Testing signalMethod and rxMethod",
        minutes: 25,
        objectives: ["Test effect primitives deterministically"],
        file: "signal-store/testing.md",
        sections: [
          "Testing `signalMethod` Instance",
          "Testing `rxMethod` Instance",
          "Mocking SignalStore Dependencies",
        ],
        extraFiles: ["signal-method.md", "rxjs-integration.md"],
      },
      {
        id: 34,
        title: "Mocking stores for component tests",
        minutes: 20,
        objectives: ["Provide a fake store to a component under test"],
        file: "signal-store/testing.md",
        sections: ["Mocking the SignalStore", "Testing Custom SignalStore Features"],
      },
      {
        id: 35,
        title: "Final project — design a feature store from requirements",
        minutes: 45,
        objectives: [
          "Turn a requirement list into a store design",
          "Justify each feature you reach for",
        ],
        file: "faq.md",
        extraFiles: ["signal-store/index.md"],
      },
    ],
  },
];

// --- Source reading ---------------------------------------------------------

const fileCache = new Map<string, string>();

async function readSource(rel: string): Promise<string> {
  const cached = fileCache.get(rel);
  if (cached !== undefined) return cached;
  const text = await readFile(path.join(SOURCE_ROOT, rel), "utf8");
  fileCache.set(rel, text);
  return text;
}

/**
 * Slice named `##`/`###` sections out of a markdown file. A lesson that maps to
 * three sections of one file should get those three, not the whole file — the
 * body is what the tutor reads aloud, and precision there is the difference
 * between teaching a concept and dumping a page.
 */
function extractSections(markdown: string, wanted: string[]): string {
  const lines = markdown.split("\n");
  const out: string[] = [];
  let capturing = false;
  let capturedLevel = 0;

  for (const line of lines) {
    const heading = /^(#{2,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      const title = heading[2]!.trim().toLowerCase();
      const match = wanted.some((w) => title.startsWith(w.toLowerCase()));

      if (match) {
        capturing = true;
        capturedLevel = level;
        out.push(line);
        continue;
      }
      // A heading at the same level or shallower ends the captured section.
      if (capturing && level <= capturedLevel) {
        capturing = false;
        continue;
      }
    }
    if (capturing) out.push(line);
  }

  return out.join("\n").trim();
}

async function buildLessonBody(spec: LessonSpec): Promise<string> {
  const primary = await readSource(spec.file);
  const body = spec.sections ? extractSections(primary, spec.sections) : primary.trim();

  if (!body) {
    throw new Error(
      `lesson ${spec.id}: no content matched sections ${JSON.stringify(spec.sections)} in ${spec.file}`,
    );
  }

  const parts = [body];
  for (const extra of spec.extraFiles ?? []) {
    parts.push(
      `\n\n---\n\n> Further reading, from \`${extra}\` — reference it, do not read it aloud.\n`,
    );
  }
  return parts.join("");
}

// --- Widgets ----------------------------------------------------------------

/**
 * One publish-time widget, on the lesson where the platform's own teaching
 * point lands hardest: computed() re-evaluation. Everything about its shape is
 * imposed by the runtime, not by preference —
 *
 *   - `output(payload)` is a VM GLOBAL, not an import. One channel, so the
 *     discriminator lives in the payload.
 *   - the host bridge is an ASYNC PULL. `await getContext()` once at boot; it
 *     will not update afterwards.
 *   - `recomputes` is a PLAIN counter, not reactive state. Incrementing tracked
 *     state inside a reactive read re-triggers that read's own watcher and
 *     hangs the VM with a stack overflow that nothing recovers from. That is
 *     not hypothetical: it is what the first widget written for the spike did.
 */
const COMPUTED_WIDGET_SOURCE: Record<string, string> = {
  "main.ts": [
    "import { html, reactive } from '@arrow-js/core'",
    "import { getContext } from 'host-bridge:tutor'",
    "",
    "const state = reactive({ count: 0, learner: '…' })",
    "",
    "// PLAIN, not reactive. See the note in scripts/seed-course.ts.",
    "let recomputes = 0",
    "",
    "void (async () => {",
    "  const ctx = await getContext()",
    "  state.learner = ctx.courseName || 'this course'",
    "})()",
    "",
    "function doubled() {",
    "  recomputes++",
    "  return state.count * 2",
    "}",
    "",
    "function bump(delta) {",
    "  state.count += delta",
    "  output({ type: 'interact', data: { count: state.count, recomputes } })",
    "  if (state.count >= 5) {",
    "    output({ type: 'complete', data: { reached: state.count, recomputes } })",
    "  }",
    "}",
    "",
    "export default html`",
    "  <div class=\"w\">",
    "    <p class=\"who\">${() => state.learner}</p>",
    "    <div class=\"row\">",
    "      <button @click=\"${() => bump(-1)}\">−</button>",
    "      <span class=\"val\">${() => state.count}</span>",
    "      <button @click=\"${() => bump(1)}\">+</button>",
    "    </div>",
    "    <p class=\"out\">doubled() = <b>${() => doubled()}</b></p>",
    "    <p class=\"hint\">re-evaluated ${() => { void state.count; return recomputes }} times</p>",
    "  </div>",
    "`",
  ].join("\n"),
  // Colours come from the widget tokens (lib/widgets/theme.ts), never
  // literals: this widget once hard-coded a dark palette and drew near-white
  // text on the light lesson page.
  "main.css": [
    ".who { margin: 0 0 12px; color: var(--w-ink-3); font-size: 12px; }",
    ".row { display: flex; align-items: center; gap: 12px; }",
    "button { width: 34px; height: 34px; padding: 0; text-align: center; font-size: 16px; }",
    ".val { font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; min-width: 2ch; text-align: center; color: var(--w-ink); }",
    ".out { margin: 14px 0 2px; color: var(--w-ink); }",
    ".out b { color: var(--w-accent); }",
    ".hint { margin: 0; color: var(--w-ink-3); font-size: 12px; }",
  ].join("\n"),
};

const EXERCISES: Record<number, Lesson["exercise"]> = {
  11: {
    id: "signal-state-patch",
    title: "Patch a signalState",
    instructions:
      "Export `createTodoState()` returning a signalState with `{ items: [], filter: 'all' }`, " +
      "and `addTodo(state, text)` which appends `{ id, text, done: false }` using patchState.",
    starterCode: [
      "import { signalState, patchState } from '@ngrx/signals';",
      "",
      "export function createTodoState() {",
      "  // your code here",
      "}",
      "",
      "export function addTodo(state, text) {",
      "  // your code here",
      "}",
    ].join("\n"),
    hints: [
      "patchState takes the state object first, then one or more partial updates.",
      "Never mutate the existing array — spread it.",
    ],
    timeout: 30_000,
  },
  17: {
    id: "with-methods-toggle",
    title: "Add a method that toggles a todo",
    instructions:
      "Extend the given TodoStore with a `toggle(id)` method in `withMethods` that flips " +
      "`done` on the matching item. Keep the update immutable.",
    starterCode: [
      "import { signalStore, withState, withMethods, patchState } from '@ngrx/signals';",
      "",
      "export const TodoStore = signalStore(",
      "  withState({ items: [] }),",
      "  withMethods((store) => ({",
      "    // your code here",
      "  })),",
      ");",
    ].join("\n"),
    hints: [
      "withMethods receives the store instance — read state by calling the signal.",
      "map() returns a new array; splice() does not.",
    ],
    timeout: 30_000,
  },
};

/**
 * Attach the tests and the reference solution from scripts/seed-exercises.
 *
 * Real files rather than strings in this script, so they can be read, edited
 * and run like code. They are excluded from the app's typecheck because they
 * import packages that live only in the grader image, and the test file
 * imports a `./solution.ts` that only exists inside the box.
 * `pnpm check:exercises` grades each solution (must pass) and each starter
 * (must not) through the real grader before anyone relies on them.
 */
async function withGrading(
  exercise: Lesson["exercise"],
): Promise<Lesson["exercise"]> {
  if (!exercise) return undefined;
  const read = async (suffix: string) => {
    const file = new URL(`./seed-exercises/${exercise.id}.${suffix}`, import.meta.url);
    return (await readFile(file, "utf8")).replace(/\r\n/g, "\n");
  };
  return { ...exercise, testCode: await read("test.ts"), solutionCode: await read("solution.ts") };
}

// --- Assembly ---------------------------------------------------------------

export async function buildCourseDefinition() {
  const sources: SourceEntry[] = [];
  const seen = new Set<string>();

  const phases: Phase[] = [];
  for (const phaseSpec of CURRICULUM) {
    const lessons: Lesson[] = [];

    for (const spec of phaseSpec.lessons) {
      const content = await buildLessonBody(spec);

      for (const file of [spec.file, ...(spec.extraFiles ?? [])]) {
        if (seen.has(file)) continue;
        seen.add(file);
        sources.push({
          type: "markdown",
          uri: file,
          hash: createHash("sha256").update(await readSource(file)).digest("hex"),
          title: file,
        });
      }

      lessons.push({
        id: spec.id,
        title: spec.title,
        estimatedMinutes: spec.minutes,
        objectives: spec.objectives,
        // NO title heading. `lib/course/builder.ts` tells the model "do not
        // include the lesson title as a heading — the UI renders that already",
        // and this file is meant to be the worked example of what the builder
        // should produce. Prepending one put the title on screen twice, at two
        // sizes, with the objectives block wedged between them, on all 35
        // lessons.
        content,
        exercise: await withGrading(EXERCISES[spec.id]),
        widgets:
          spec.id === 1
            ? [
                {
                  id: "computed-reevaluation",
                  title: "When does computed() re-evaluate?",
                  source: COMPUTED_WIDGET_SOURCE,
                  contextKeys: ["courseName"],
                },
              ]
            : undefined,
        sources: [spec.file, ...(spec.extraFiles ?? [])],
      });
    }

    phases.push({ id: phaseSpec.id, title: phaseSpec.title, lessons });
  }

  const definition = {
    courseId: COURSE_ID,
    creatorId: CREATOR_ID,
    version: VERSION,
    snapshot: {
      createdAt: new Date().toISOString(),
      sourceManifest: { sources, fetchedAt: new Date().toISOString() },
      metadata: {
        name: "NgRx SignalStore",
        slug: "ngrx-signal-store",
        description:
          "Signal-based state management for Angular, from the primitives up: " +
          "signals, signalState, the full SignalStore, and the entity, events " +
          "and RxJS plugins.",
        difficulty: "intermediate" as const,
        language: "en",
        tags: ["angular", "ngrx", "signals", "state-management", "typescript"],
        estimatedHours: 15,
        targetAudience:
          "Angular developers who know components and services and want signal-based state management.",
        prerequisites: ["TypeScript", "Angular components and dependency injection"],
      },
      agentConfig: {
        model: "claude-opus-5-5",
        persona: {
          name: "Sig",
          personality:
            "You are a patient, precise Angular instructor. You teach the way a " +
            "good pair-programmer explains: shortest runnable example first, " +
            "then the why, then a question back. You do not lecture, and you do " +
            "not move on until the learner has actually answered.",
          expertise: ["Angular", "Angular Signals", "NgRx SignalStore", "RxJS", "TypeScript"],
          tone: "conversational" as const,
        },
        pedagogy: {
          approach: "code-first" as const,
          pacing: "adaptive" as const,
          maxConceptsPerMessage: 1,
          alwaysShowCodeFirst: true,
          useRunningExample: true,
          runningExampleSuggestions: ["TodoStore", "ProductStore", "BookStore"],
          challengeAfterEachConcept: true,
        },
        commands: {
          skip: "Mark the current lesson skipped and move to the next",
          deeper: "Go into more detail on the current topic",
          exercise: "Give a harder practice problem",
          review: "Summarize everything covered so far",
          "quiz me": "Five quick questions on everything covered so far, then record the result",
          progress: "Show completed lessons, current phase, and quiz scores",
          notes: "Show all notes recorded during learning",
          help: "Show the command list",
        },
        systemPromptExtensions: [
          "## Course-specific rules",
          "- SignalStore is NOT the older RxJS-based @ngrx/store. When the learner",
          "  reaches for Actions, Reducers, Effects or Selectors, name the",
          "  confusion immediately and show the SignalStore equivalent.",
          "- Do not answer SignalStore API questions from memory. The lesson",
          "  bodies are the source of truth; read them with readLesson.",
          "- Angular foundations come first. If the learner cannot explain when a",
          "  computed() re-evaluates, go back to Phase 0 before teaching stores —",
          "  every flawed store traces back to a misread primitive.",
          "- Prefer modern Angular throughout: standalone components, inject(),",
          "  OnPush, and the @if / @for control flow.",
        ].join("\n"),
      },
      runtime: {
        languages: ["typescript"],
        nodeVersion: "22",
        dependencies: {
          "@angular/core": "^20.0.0",
          "@ngrx/signals": "^20.0.0",
          rxjs: "^7.8.0",
        },
        harnessImage: HARNESS_IMAGE,
      },
      phases,
    },
  };

  return definition;
}

async function main(): Promise<void> {
  const definition = await buildCourseDefinition();
  const phases = definition.snapshot.phases;
  const lessonCount = phases.reduce((n, p) => n + p.lessons.length, 0);
  const sourceCount = definition.snapshot.sourceManifest.sources.length;

  if (DRY_RUN) {
    // Assembly only — no snapshot directory, no database. Enough to prove the
    // 35 lessons resolve to real content from real files, which is the half of
    // this script that does not need Postgres running.
    console.log(`assembled "NgRx SignalStore" v${VERSION} (dry run)`);
    console.log(`  ${lessonCount} lessons across ${phases.length} phases`);
    console.log(`  ${sourceCount} source files from ${SOURCE_ROOT}`);
    for (const phase of phases) {
      console.log(`\n  Phase ${phase.id} — ${phase.title}`);
      for (const lesson of phase.lessons) {
        const chars = lesson.content.length;
        console.log(
          `    ${String(lesson.id).padStart(2)}. ${lesson.title.padEnd(60).slice(0, 60)} ` +
            `${String(chars).padStart(6)} chars` +
            `${lesson.exercise ? "  +exercise" : ""}` +
            `${lesson.widgets?.length ? "  +widget" : ""}`,
        );
      }
    }
    return;
  }

  const { publishSnapshot } = await import("../lib/course/publish");
  const { ensureSeedUsers } = await import("./seed-users");

  await ensureSeedUsers(CREATOR_ID);
  // Seeding is the one path whose whole job is to create the course row from a
  // fixed id, so it opts in to what `publishSnapshot` otherwise refuses.
  const result = await publishSnapshot({ ...definition, create: true });

  console.log(
    `seeded "NgRx SignalStore" v${result.version} — ${lessonCount} lessons across ${phases.length} phases`,
  );
  console.log(`  sources : ${sourceCount} files from ${SOURCE_ROOT}`);
  console.log(`  snapshot: ${result.dir}`);
  console.log(`  next    : pnpm seed:db  (creates a demo learner and enrols them)`);
}

// Only when run as a script. Tests import `buildCourseDefinition` directly.
const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
