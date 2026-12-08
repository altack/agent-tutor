/**
 * Widget recipes — worked source for the four shapes that cover most teaching.
 *
 * Why these exist. The tutor emitted zero widgets across every session in the
 * database until `emitWidget`'s description was rebalanced, and the diagnosis
 * then was that the tool read as a hazardous last resort. The residue of that
 * is still real: the runtime is a REDUCED Arrow, a model that knows the
 * published library writes valid Arrow this VM cannot execute, and the cost of
 * getting it wrong is a broken island in front of a learner. Recipes make the
 * cheap path the correct one.
 *
 * They are deliberately NOT in the tool description. Tools render at prompt
 * position 0 and are part of the stable cached prefix, so a thousand tokens of
 * source there is a thousand tokens on every session's cache write. The
 * description carries one line naming them; this is pulled on demand through
 * `readReference({what:"widget_recipes"})` and lands in the cached history like
 * any other tool result.
 *
 * Every recipe here is checked by `tests/widget-recipes.test.ts` against what
 * the VM actually exports. Two rules earn their own guards because both have
 * already shipped a broken widget:
 *
 *   - no `computed()` — it does not exist in this runtime
 *   - no `.key()` on an html template — valid in @arrow-js/core, absent here,
 *     and it throws at mount rather than degrading
 *
 * An earlier convention kept reactive expressions out of attribute position,
 * because nothing had proved them. A read of the sandbox source since then
 * found them supported and tested (vm/runtime/runtime.ts, index.spec.ts), and
 * better than re-rendering: the element survives, so a CSS transition can
 * animate the change. The recipes may use them.
 */

import { WIDGET_STYLE_GUIDE } from "@/lib/widgets/theme";

export interface WidgetRecipe {
  name: string;
  /** When the tutor should reach for this one. */
  when: string;
  source: string;
}

const MULTIPLE_CHOICE = `import { html, reactive } from '@arrow-js/core'

// Everything the question needs, declared once. Keep the correct answer here:
// the learner cannot read VM source, and you get told what they picked either
// way.
const QUESTION = 'Which of these re-runs when count changes?'
const OPTIONS = [
  { id: 'a', label: 'Only the template expression' },
  { id: 'b', label: 'Only the derived function' },
  { id: 'c', label: 'Both, because the template calls the function' },
]
const CORRECT = 'c'

const state = reactive({ picked: '', answered: false })

function choose(id) {
  if (!state.answered) state.picked = id
}

function submit() {
  if (!state.picked || state.answered) return
  state.answered = true
  // ONE answer event, when they commit. This is the payload that reaches the
  // tutor as a turn.
  output({
    type: 'answer',
    data: {
      prompt: QUESTION,
      answer: OPTIONS.find((o) => o.id === state.picked).label,
      correct: state.picked === CORRECT,
    },
  })
}

export default html\`
  <div class="q">
    <p class="ask">\${QUESTION}</p>
    <div class="opts">
      \${() =>
        OPTIONS.map(
          (o) => html\`
            <button
              class="\${state.picked === o.id ? 'opt on' : 'opt'}"
              @click="\${() => choose(o.id)}"
            >
              \${o.label}
            </button>
          \`,
        )}
    </div>
    <div class="foot">
      <button class="go" @click="\${submit}">
        \${() => (state.answered ? 'Sent' : 'Answer')}
      </button>
      \${() =>
        state.answered
          ? html\`<span class="fb"
              >\${state.picked === CORRECT ? 'That is the one.' : 'Not quite.'}</span
            >\`
          : ''}
    </div>
  </div>
\``;

const COMPARISON = `import { html, reactive } from '@arrow-js/core'

// Two states of the same thing, switched between rather than described. The
// point is that the learner drives the switch.
const CASES = {
  before: { title: 'Without the guard', lines: ['read()', 'write()', 'read()  // stale'] },
  after: { title: 'With the guard', lines: ['read()', 'write()', 'read()  // fresh'] },
}

const state = reactive({ which: 'before', switches: 0 })

function show(which) {
  if (state.which === which) return
  state.which = which
  state.switches++
  // Telemetry, not a question. Does not interrupt the tutor; arrives as
  // context on whatever the learner answers next.
  output({ type: 'interact', data: { viewing: which, switches: state.switches } })
}

export default html\`
  <div class="cmp">
    <div class="tabs">
      \${() =>
        Object.keys(CASES).map(
          (k) => html\`
            <button
              class="\${state.which === k ? 'tab on' : 'tab'}"
              @click="\${() => show(k)}"
            >
              \${CASES[k].title}
            </button>
          \`,
        )}
    </div>
    <pre class="code">
\${() => CASES[state.which].lines.join('\\n')}</pre
    >
  </div>
\``;

const STEPPER = `import { html, reactive } from '@arrow-js/core'

// An order of operations, walked one step at a time. A paragraph listing these
// in order is the thing this replaces.
const STEPS = [
  { code: 'const s = signal(1)', note: 'Nothing has read s yet.' },
  { code: 'const d = () => s() * 2', note: 'Still nothing — d has not been called.' },
  { code: 'render(d())', note: 'First read. d runs, and now depends on s.' },
  { code: 's.set(2)', note: 'The dependency fires, and only then does d run again.' },
]

const state = reactive({ at: 0 })

function step(delta) {
  const next = state.at + delta
  if (next < 0 || next >= STEPS.length) return
  state.at = next
  if (next === STEPS.length - 1) {
    output({ type: 'complete', data: { reachedEnd: true } })
  }
}

export default html\`
  <div class="steps">
    <ol class="trace">
      \${() =>
        STEPS.map(
          (s, i) => html\`
            <li class="\${i === state.at ? 'line on' : i < state.at ? 'line done' : 'line'}">
              <code>\${s.code}</code>
            </li>
          \`,
        )}
    </ol>
    <p class="note">\${() => STEPS[state.at].note}</p>
    <div class="nav">
      <button @click="\${() => step(-1)}">Back</button>
      <span class="count">\${() => state.at + 1} / \${STEPS.length}</span>
      <button @click="\${() => step(1)}">Next</button>
    </div>
  </div>
\``;

const LIVE_DEMO = `import { html, reactive } from '@arrow-js/core'
import { getContext } from 'host-bridge:tutor'

// A driveable input and a value derived from it. Note \`runs\` is a PLAIN
// counter: incrementing tracked state inside a reactive read re-triggers that
// read's own watcher and hangs the VM with nothing to recover it.
const state = reactive({ n: 3, lesson: '' })
let runs = 0

void (async () => {
  const ctx = await getContext()
  state.lesson = ctx.lessonTitle || ''
})()

function derived() {
  runs++
  return state.n * state.n
}

function set(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return
  state.n = n
  // Fine to send on every drag: 'interact' never produces a turn. The most
  // recent one is handed to the tutor as context when the learner next
  // answers something, which is how it learns what they were exploring.
  output({ type: 'interact', data: { n, recomputes: runs } })
}

export default html\`
  <div class="demo">
    <p class="where">\${() => state.lesson}</p>
    <label class="row">
      <span>n</span>
      <!-- event.value is handed to you directly; there is no DOM node here. -->
      <input type="range" min="1" max="12" value="3" @input="\${(e) => set(e.value)}" />
      <b class="n">\${() => state.n}</b>
    </label>
    <p class="out">n squared = <b>\${() => derived()}</b></p>
    <p class="hint">
      recomputed \${() => {
        void state.n
        return runs
      }} times
    </p>
  </div>
\``;

export const WIDGET_RECIPES: WidgetRecipe[] = [
  {
    name: "multiple_choice",
    when:
      "Checking whether a concept landed. Emits one 'answer' when the learner " +
      "commits, which reaches you as their turn.",
    source: MULTIPLE_CHOICE,
  },
  {
    name: "comparison",
    when:
      "Two states of the same code side by side — before/after, with/without. " +
      "The learner drives the switch.",
    source: COMPARISON,
  },
  {
    name: "stepper",
    when:
      "An order of operations, or an execution walked one line at a time. " +
      "Replaces a numbered list of what happens when.",
    source: STEPPER,
  },
  {
    name: "live_demo",
    when:
      "A value the learner can drive and a result derived from it. Shows " +
      "re-evaluation, laziness, and caching behaviour that prose only asserts.",
    source: LIVE_DEMO,
  },
];

/** What `readReference({what:"widget_recipes"})` returns. */
export function renderRecipes(): string {
  return [
    "Four tested widget shapes for this runtime. Adapt one — change the " +
      "content, keep the structure. Every one of these mounts against the " +
      "reduced Arrow the VM actually implements.",
    "",
    "Conventions they all follow, and you should too:",
    "- Dynamic values live inside ${() => ...} expressions: text, templates, " +
      "or attribute values. A reactive class or style on an element that stays " +
      "put is how to animate — the change transitions instead of popping.",
    "- Counters that must not be tracked are plain `let`, never reactive.",
    "- One 'answer' per question, sent when the learner commits.",
    "",
    WIDGET_STYLE_GUIDE,
    "",
    ...WIDGET_RECIPES.flatMap((r) => [
      `## ${r.name}`,
      r.when,
      "",
      "```js",
      r.source,
      "```",
      "",
    ]),
  ].join("\n");
}
