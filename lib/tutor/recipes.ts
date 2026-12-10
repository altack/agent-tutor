/**
 * Widget recipes: worked source for the shapes that cover most teaching.
 *
 * Why these exist. The tutor emitted zero widgets across every session in the
 * database until `emitWidget`'s description was rebalanced, and the diagnosis
 * then was that the tool read as a hazardous last resort. The residue of that
 * is still real: the runtime is a REDUCED Arrow, a model that knows the
 * published library writes valid Arrow this VM cannot execute, and the cost of
 * getting it wrong is a broken island in front of a learner. Recipes make the
 * cheap path the correct one.
 *
 * They are also the tutor's taste. It adapts what it is shown, so a recipe
 * that draws plain buttons with private class names teaches plain buttons: the
 * first set did exactly that, and the widgets written from them looked like
 * forms (monochrome `currentColor` CSS, no visible selected state). These
 * compose the themed classes in lib/widgets/theme.ts and ship no CSS of their
 * own, so a copy looks finished in both themes. /dev/widgets mounts each one.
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
 *   - no `computed()`: it does not exist in this runtime
 *   - no `.key()` on an html template: valid in @arrow-js/core, absent here,
 *     and it throws at mount rather than degrading
 *
 * Reactive attributes (class="${() => ...}") are supported and tested by the
 * sandbox itself (vm/runtime/runtime.ts, "supports attribute interpolation
 * updates" in its index.spec.ts), and they beat re-rendering: the element
 * survives, so a CSS transition animates the change. The recipes lean on them.
 */

import type Anthropic from "@anthropic-ai/sdk";
import { WIDGET_STYLE_GUIDE } from "@/lib/widgets/theme";

/**
 * Bumped whenever the recipes or the style guide change in a way the tutor
 * should pick up. A session reads the recipes once and keeps that copy in its
 * history, so without this an old session goes on adapting the old ones, and
 * copying the widgets it wrote from them, for good. `recipesStale` spots that,
 * and the turn's state message asks for a fresh read.
 */
export const RECIPES_VERSION = 3;
const RECIPES_MARKER = `Widget recipes v${RECIPES_VERSION}.`;
/** In every version's opening line, the first one included. */
const RECIPES_SIGNATURE = "widget shapes for this runtime";

export interface WidgetRecipe {
  name: string;
  /** When the tutor should reach for this one. */
  when: string;
  source: string;
}

const MULTIPLE_CHOICE = `import { html, reactive } from '@arrow-js/core'
import { highlight } from 'host-bridge:tutor'

// The code being asked about, the question, and why each option is right or
// wrong, declared once. The learner cannot read VM source, so the answer can
// live here. Show the code: a question about code nobody can see is a riddle.
const CODE = \`const count = signal(1)
const double = () => count() * 2
effect(() => console.log(double()))\`
const QUESTION = 'count.set(2) runs. What runs again?'
const OPTIONS = [
  { id: 'a', label: 'Only double()', why: 'double() runs, but only because something calls it.' },
  { id: 'b', label: 'Only the effect', why: 'The effect runs, and it calls double() as it does.' },
  { id: 'c', label: 'Both of them', why: 'The effect reads double(), which reads count.' },
]
// Coloured like the lesson's code: lines of [kind, text] tokens.
const LINES = await highlight(CODE, 'ts')
const CORRECT = 'c'
const KEYS = 'ABCD'

const state = reactive({ picked: '', answered: false })

function choose(id) {
  if (!state.answered) state.picked = id
}

function submit() {
  if (!state.picked || state.answered) return
  state.answered = true
  // ONE answer event, when they commit. It reaches the tutor as their turn.
  output({
    type: 'answer',
    data: {
      prompt: QUESTION,
      answer: OPTIONS.find((o) => o.id === state.picked).label,
      correct: state.picked === CORRECT,
    },
  })
}

// Each option's state as a class; the base sheet draws all of them. The why
// shows under the right answer and the wrong pick, so the verdict stays short.
function look(o) {
  if (!state.answered) return state.picked === o.id ? 'choice selected' : 'choice'
  if (o.id === CORRECT) return 'choice correct'
  return o.id === state.picked ? 'choice wrong' : 'choice dim'
}

export default html\`
  <div class="stack">
    <div class="prompt">
      <span class="eyebrow">Quick check</span>
      <p>\${QUESTION}</p>
      <pre><code>\${LINES.map((line) => html\`<span class="line">\${line.map(([k, t]) => (k ? html\`<span class="tk-\${k}">\${t}</span>\` : t))}</span>\`)}</code></pre>
    </div>
    <div class="choices">
      \${OPTIONS.map(
        (o, i) => html\`
          <button class="\${() => look(o)}" @click="\${() => choose(o.id)}">
            <span class="key">\${KEYS[i]}</span>
            <span>
              \${o.label}
              \${() => (state.answered && (o.id === CORRECT || o.id === state.picked)
                ? html\`<span class="why">\${o.why}</span>\`
                : '')}
            </span>
          </button>
        \`,
      )}
    </div>
    \${() =>
      state.answered
        ? html\`<div class="feedback \${state.picked === CORRECT ? 'ok' : 'bad'}">
            <span><strong>\${state.picked === CORRECT
              ? 'That is the one.'
              : \`Not quite: it is \${KEYS[OPTIONS.findIndex((o) => o.id === CORRECT)]}.\`}</strong></span>
          </div>\`
        : html\`<div class="row">
            <button class="primary" disabled="\${() => !state.picked}" @click="\${submit}">
              Check answer
            </button>
          </div>\`}
  </div>
\``;

const COMPARISON = `import { html, reactive } from '@arrow-js/core'
import { highlight } from 'host-bridge:tutor'

// Two versions of the same code, switched between rather than described. The
// lines are shared, so each stays on screen and only its class changes: what
// was removed strikes through and what was added lights up, animated.
const LINES = [
  { code: 'let total = 0', in: ['before', 'after'] },
  { code: 'for (let i = 0; i <= items.length; i++) {', in: ['before'] },
  { code: '  total += items[i].price', in: ['before'] },
  { code: 'for (const item of items) {', in: ['after'] },
  { code: '  total += item.price', in: ['after'] },
  { code: '}', in: ['before', 'after'] },
]
const CASES = {
  before: { label: 'Index loop', tone: 'bad', note: 'i reaches items.length, so the last pass reads undefined.price.' },
  after: { label: 'for...of', tone: 'ok', note: 'No index to get wrong: it stops at the last item.' },
}

// One call for all the lines, so a token that spans lines still colours right.
const TOKENS = await highlight(LINES.map((l) => l.code).join('\\n'), 'ts')
const tokens = (i) => TOKENS[i].map(([k, t]) => (k ? html\`<span class="tk-\${k}">\${t}</span>\` : t))

const state = reactive({ which: 'before', switches: 0 })

function show(which) {
  if (state.which === which) return
  state.which = which
  state.switches++
  // Telemetry, not a question: no turn. Arrives as context with their next answer.
  output({ type: 'interact', data: { viewing: which, switches: state.switches } })
}

function lineClass(l) {
  if (l.in.length === 2) return 'line'
  if (l.in.includes(state.which)) return state.which === 'after' ? 'line add' : 'line hl'
  return state.which === 'after' ? 'line del' : 'line dim'
}

export default html\`
  <div class="stack">
    <div class="spread">
      <span class="eyebrow">Same loop, two ways</span>
      <div class="seg">
        \${Object.keys(CASES).map(
          (k) => html\`<button
            class="\${() => (state.which === k ? 'selected' : '')}"
            @click="\${() => show(k)}"
          >\${CASES[k].label}</button>\`,
        )}
      </div>
    </div>
    <pre><code>\${LINES.map((l, i) => html\`<span class="\${() => lineClass(l)}">\${tokens(i)}</span>\`)}</code></pre>
    \${() => html\`<div class="callout \${CASES[state.which].tone} fade-in">\${CASES[state.which].note}</div>\`}
  </div>
\``;

const STEPPER = `import { html, reactive } from '@arrow-js/core'
import { highlight } from 'host-bridge:tutor'

// An execution walked one step at a time: the code with the current line lit,
// what just happened beside it, and Play to run the whole thing.
const CODE = ['const s = signal(1)', 'const d = () => s() * 2', 'render(d())', 's.set(2)']
const STEPS = [
  { line: 0, title: 'Create the signal', note: 'Nothing has read s yet.' },
  { line: 1, title: 'Define d', note: 'Still nothing runs: d is not called.' },
  { line: 2, title: 'First read', note: 'd runs, reads s, and now depends on it.' },
  { line: 3, title: 'Write', note: 's changes, so d runs again. Only now.' },
]
const LAST = STEPS.length - 1
const TOKENS = await highlight(CODE.join('\\n'), 'ts')
const tokens = (i) => TOKENS[i].map(([k, t]) => (k ? html\`<span class="tk-\${k}">\${t}</span>\` : t))

const state = reactive({ at: 0, playing: false })
let timer = 0
let finished = false

function go(i) {
  state.at = Math.max(0, Math.min(LAST, i))
  if (state.at === LAST) {
    stop()
    if (!finished) output({ type: 'complete', data: { reachedEnd: true } })
    finished = true
  }
}
function stop() {
  clearInterval(timer)
  state.playing = false
}
function play() {
  if (state.playing) return stop()
  if (state.at === LAST) state.at = 0
  state.playing = true
  timer = setInterval(() => go(state.at + 1), 1400)
}
function lineClass(i) {
  const now = STEPS[state.at].line
  return i === now ? 'line hl' : i < now ? 'line' : 'line dim'
}

export default html\`
  <div class="stack">
    <div class="split">
      <pre><code>\${CODE.map((_, i) => html\`<span class="\${() => lineClass(i)}">\${tokens(i)}</span>\`)}</code></pre>
      <ol class="timeline">
        \${STEPS.map(
          (s, i) => html\`<li class="\${() => (i === state.at ? 'on' : i < state.at ? 'done' : '')}">
            <strong>\${s.title}</strong>
            <div class="small">\${s.note}</div>
          </li>\`,
        )}
      </ol>
    </div>
    <div class="spread">
      <div class="dots">
        \${STEPS.map((_, i) => html\`<span class="\${() => (i === state.at ? 'now' : i < state.at ? 'on' : '')}"></span>\`)}
      </div>
      <div class="row">
        <button class="ghost sm" disabled="\${() => state.at === 0}" @click="\${() => { stop(); go(state.at - 1) }}">Back</button>
        <button class="sm" @click="\${play}">\${() => (state.playing ? 'Pause' : 'Play')}</button>
        <button class="primary sm" disabled="\${() => state.at === LAST}" @click="\${() => { stop(); go(state.at + 1) }}">Next</button>
      </div>
    </div>
  </div>
\``;

const LIVE_DEMO = `import { html, reactive } from '@arrow-js/core'
import { getContext } from 'host-bridge:tutor'

// A value the learner drives and what is derived from it, drawn as it moves.
// The bars are always there and only their widths are reactive, so they glide
// instead of popping. \`runs\` is a PLAIN counter: writing tracked state inside
// a reactive read re-triggers that read and hangs the VM.
const MAX = 8
const state = reactive({ n: 4, lesson: '' })
let runs = 0

void (async () => {
  const ctx = await getContext()
  state.lesson = ctx.lessonTitle || ''
})()

function total() {
  runs++
  let t = 0
  for (let i = 1; i <= state.n; i++) t += i * i
  return t
}
function width(i) {
  return i < state.n ? Math.round(((i + 1) * (i + 1) * 100) / (state.n * state.n)) : 0
}
function set(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return
  state.n = n
  // Fine on every drag: 'interact' never makes a turn.
  output({ type: 'interact', data: { n, recomputes: runs } })
}

export default html\`
  <div class="stack">
    <span class="eyebrow">\${() => state.lesson || 'Try it'}</span>
    <label class="row">
      <span class="small muted">n</span>
      <input class="grow" type="range" min="1" max="\${MAX}" value="4" @input="\${(e) => set(e.value)}" />
      <span class="chip accent">n = \${() => state.n}</span>
    </label>
    <div class="bars">
      \${Array.from({ length: MAX }, (_, i) => html\`<div class="\${() => (i < state.n ? 'bar hue-sky' : 'bar hue-sky dim')}">
        <span class="small muted">\${i + 1}²</span>
        <span class="track"><span style="width: \${() => width(i)}%"></span></span>
        <b>\${() => (i < state.n ? (i + 1) * (i + 1) : '')}</b>
      </div>\`)}
    </div>
    <div class="stat">
      <span class="big">\${() => total()}</span>
      <small>sum of squares, recomputed \${() => { void state.n; return runs }} times</small>
    </div>
  </div>
\``;

const SORT_ROUNDS = `import { html, reactive } from '@arrow-js/core'

// Sorting cases into kinds, a round at a time: the case, the kinds as answers,
// the verdict with its why, and buckets that fill up as they go. One 'answer'
// per round, misses included, so the tutor knows what to go back over.
// Each kind is a tile: a glyph in its hue, the name, and a hint short enough
// to read at a glance.
const KINDS = [
  { id: 'array', label: 'Array', glyph: '[ ]', hint: 'ordered, repeats', hue: 'hue-sky' },
  { id: 'set', label: 'Set', glyph: '{ }', hint: 'unique values', hue: 'hue-mint' },
  { id: 'map', label: 'Map', glyph: 'k:v', hint: 'key to value', hue: 'hue-peach' },
]
const POOL = [
  { t: 'Messages, in the order they arrived', a: 'array', why: 'Order matters and repeats are fine.' },
  { t: 'The unique tags on a post', a: 'set', why: 'Membership only, no duplicates.' },
  { t: 'Look up a user by their id', a: 'map', why: 'A key to a value.' },
  { t: 'Which ids have been seen already', a: 'set', why: 'A yes or no per id.' },
  { t: 'How often each word appears', a: 'map', why: 'Word to count.' },
  { t: 'The last ten search queries', a: 'array', why: 'Ordered, trimmed at one end.' },
  { t: 'Rendered pages by URL', a: 'map', why: 'URL to page.' },
]
const SIZE = 5

const state = reactive({ round: 1, at: 0, picked: '', score: 0, done: false, log: [] })
let order = []

function shuffle() {
  const idx = POOL.map((_, i) => i)
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const t = idx[i]; idx[i] = idx[j]; idx[j] = t
  }
  order = idx.slice(0, SIZE)
}
shuffle()

function item() {
  void state.round // a new round reshuffles \`order\`, which is not tracked
  return POOL[order[state.at]]
}
function kind(id) {
  return KINDS.find((k) => k.id === id)
}

function pick(id) {
  if (state.picked || state.done) return
  const it = item()
  state.picked = id
  if (id === it.a) state.score++
  // Replace, never push: a new array is a change the template sees.
  state.log = [...state.log, { t: it.t, a: it.a, picked: id, ok: id === it.a }]
}
function next() {
  if (!state.picked) return
  if (state.at < SIZE - 1) {
    state.at++
    state.picked = ''
    return
  }
  state.done = true
  const misses = state.log.filter((l) => !l.ok).map((l) => \`\${l.t} (said \${l.picked}, is \${l.a})\`)
  output({
    type: 'answer',
    data: {
      prompt: \`Sort round \${state.round}: array, set or map?\`,
      answer: \`\${state.score}/\${SIZE}\`,
      misses: misses.join(' | ') || 'none',
    },
  })
}
function again() {
  shuffle()
  state.log = []
  state.at = 0
  state.picked = ''
  state.score = 0
  state.done = false
  state.round++
}

function look(k) {
  if (!state.picked) return \`choice \${k.hue}\`
  if (k.id === item().a) return \`choice \${k.hue} correct\`
  return k.id === state.picked ? \`choice \${k.hue} wrong\` : \`choice \${k.hue} dim\`
}
function dot(i) {
  const l = state.log[i]
  if (l) return l.ok ? 'ok' : 'bad'
  return i === state.at && !state.done ? 'now' : ''
}

export default html\`
  <div class="stack">
    <div class="hud">
      <span class="eyebrow">Round \${() => state.round}</span>
      <div class="dots wide grow">
        \${Array.from({ length: SIZE }, (_, i) => html\`<span class="\${() => dot(i)}"></span>\`)}
      </div>
      <span class="chip accent">\${() => state.score} / \${SIZE}</span>
    </div>
    \${() =>
      state.done
        ? html\`<div class="card muted center stack pop-in">
            <div class="stat">
              <span class="big">\${state.score} / \${SIZE}</span>
              <small>\${state.score === SIZE ? 'Clean sweep.' : 'Misses are outlined in the buckets.'}</small>
            </div>
            <button class="primary" @click="\${again}">Another round</button>
          </div>\`
        : html\`<div class="stack">
            <div class="prompt">
              <span class="eyebrow">Case \${state.at + 1} of \${SIZE} · which fits?</span>
              <p>\${item().t}</p>
            </div>
            <div class="choices inline">
              \${KINDS.map((k) => html\`<button class="\${() => look(k)}" @click="\${() => pick(k.id)}">
                <span class="key mono">\${k.glyph}</span>
                <span>\${k.label}<small>\${k.hint}</small></span>
              </button>\`)}
            </div>
            \${() =>
              state.picked
                ? html\`<div class="feedback \${state.picked === item().a ? 'ok' : 'bad'}">
                    <span>
                      <strong>\${state.picked === item().a ? 'Right.' : \`It is \${kind(item().a).label}.\`}</strong>
                      \${item().why}
                    </span>
                    <button class="primary sm" @click="\${next}">\${state.at === SIZE - 1 ? 'See the score' : 'Next'}</button>
                  </div>\`
                : ''}
          </div>\`}
    <div class="buckets">
      \${KINDS.map((k) => html\`<div class="bucket \${k.hue}">
        <header><span>\${k.label}</span><span>\${() => state.log.filter((l) => l.a === k.id).length}</span></header>
        \${() => state.log.filter((l) => l.a === k.id).map((l) => html\`<div class="\${l.ok ? 'item' : 'item wrong'}">\${l.t}</div>\`)}
      </div>\`)}
    </div>
  </div>
\``;

const DIAGRAM = `import { html, svg, reactive } from '@arrow-js/core'

// A system drawn, then driven. Send lights the path hop by hop, with a ripple
// where each hop lands; the switch changes the path, which is the lesson.
// Shapes stay put and only their classes change, so every change transitions.
const NODES = [
  { id: 'client', label: 'Client', x: 60, hue: 'hue-sky' },
  { id: 'api', label: 'API', x: 200, hue: 'hue-lav' },
  { id: 'cache', label: 'Cache', x: 340, hue: 'hue-mint' },
  { id: 'db', label: 'Database', x: 480, hue: 'hue-peach' },
]
const Y = 50

const state = reactive({ warm: false, step: -1, busy: false, sent: 0 })

function path() {
  return state.warm ? ['client', 'api', 'cache'] : ['client', 'api', 'cache', 'db']
}
function toggle() {
  if (state.busy) return
  state.warm = !state.warm
  state.step = -1
}
function send() {
  if (state.busy) return
  const hops = path()
  state.busy = true
  state.sent++
  state.step = 0
  const timer = setInterval(() => {
    if (state.step < hops.length - 1) {
      state.step++
      return
    }
    clearInterval(timer)
    state.busy = false
    output({ type: 'interact', data: { warm: state.warm, hops: hops.length, sent: state.sent } })
  }, 650)
}

function nodeClass(n) {
  const i = path().indexOf(n.id)
  if (i === -1) return 'node dim'
  return i <= state.step ? \`node \${n.hue}\` : 'node'
}
function edgeClass(to) {
  const i = path().indexOf(to)
  if (i === -1) return 'edge dim'
  if (i === state.step && state.busy) return 'edge active flow'
  return i <= state.step ? 'edge active' : 'edge'
}
function caption() {
  if (state.step < 0) return 'Press Send and follow the request.'
  return state.warm
    ? 'A hit: the cache answers and the database never hears of it.'
    : 'A miss: the request goes all the way to the database.'
}

export default html\`
  <div class="stack">
    <div class="spread">
      <button class="switch" role="switch" aria-checked="\${() => String(state.warm)}" @click="\${toggle}">
        Cache is warm
      </button>
      <button class="primary sm" disabled="\${() => state.busy}" @click="\${send}">Send a request</button>
    </div>
    <svg viewBox="0 0 540 100" role="img" aria-label="Client, API, cache and database, left to right">
      \${NODES.slice(1).map(
        (n, i) => svg\`<line class="\${() => edgeClass(n.id)}"
          x1="\${NODES[i].x + 46}" y1="\${Y}" x2="\${n.x - 46}" y2="\${Y}"></line>\`,
      )}
      \${NODES.map(
        (n) => svg\`<g>
          <rect class="\${() => nodeClass(n)}" x="\${n.x - 46}" y="\${Y - 22}" width="92" height="44" rx="12"></rect>
          <text x="\${n.x}" y="\${Y + 4}" text-anchor="middle">\${n.label}</text>
          \${() => (path()[state.step] === n.id
            ? svg\`<rect class="ping \${n.hue}" x="\${n.x - 46}" y="\${Y - 22}" width="92" height="44" rx="12"></rect>\`
            : '')}
        </g>\`,
      )}
    </svg>
    <p class="small muted">\${() => caption()}</p>
  </div>
\``;

export const WIDGET_RECIPES: WidgetRecipe[] = [
  {
    name: "multiple_choice",
    when:
      "Checking whether a concept landed. Lettered options, the why revealed " +
      "on the right and the wrong pick, one 'answer' when they commit.",
    source: MULTIPLE_CHOICE,
  },
  {
    name: "comparison",
    when:
      "Two versions of the same code: before/after, with/without. The learner " +
      "drives the switch; removed lines strike through, added ones light up.",
    source: COMPARISON,
  },
  {
    name: "stepper",
    when:
      "An order of operations, or an execution walked line by line, with Play. " +
      "Replaces a numbered list of what happens when.",
    source: STEPPER,
  },
  {
    name: "live_demo",
    when:
      "A value the learner drives and what is derived from it, drawn as bars " +
      "that glide. Shows re-evaluation and caching that prose only asserts.",
    source: LIVE_DEMO,
  },
  {
    name: "sort_rounds",
    when:
      "Practice by sorting cases into kinds, in rounds of five, with a score, " +
      "the why after each, and buckets that fill. One 'answer' per round.",
    source: SORT_ROUNDS,
  },
  {
    name: "diagram",
    when:
      "A system or data flow drawn in SVG and driven: a button sends something " +
      "through it hop by hop, a switch changes the path.",
    source: DIAGRAM,
  },
];

/** What `readReference({what:"widget_recipes"})` returns. */
export function renderRecipes(): string {
  return [
    `${RECIPES_MARKER} Six tested widget shapes for this runtime. Adapt one: change the ` +
      "content, keep the structure and the classes. Every one mounts against " +
      "the reduced Arrow the VM actually implements, and none needs main.css.",
    "",
    "Conventions they all follow, and you should too:",
    "- Dynamic values live inside ${() => ...} expressions: text, templates, " +
      "or attribute values. A reactive class or style on an element that stays " +
      "put is how to animate: the change transitions instead of popping.",
    "- Counters that must not be tracked are plain `let`, never reactive.",
    "- Arrays in state are replaced, never pushed: state.log = [...state.log, x].",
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

/**
 * True when the history holds the recipes only in an older version: the tutor
 * read them before they changed and has not read them since.
 */
export function recipesStale(history: Anthropic.MessageParam[]): boolean {
  let seen = false;
  for (const message of history) {
    if (typeof message.content === "string") continue;
    for (const block of message.content) {
      if (block.type !== "tool_result") continue;
      const text =
        typeof block.content === "string"
          ? block.content
          : (block.content ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
      if (!text.includes(RECIPES_SIGNATURE)) continue;
      if (text.includes(RECIPES_MARKER)) return false;
      seen = true;
    }
  }
  return seen;
}
