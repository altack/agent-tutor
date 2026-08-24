# AgentTutor

AI-native learning platform. **Lessons are programs the agent writes, not
documents it retrieves.**

This is the implementation repo. The blueprint is
`../learn-signal-store/AGENT_TUTOR_PLATFORM.md`; the de-risking spikes and their
findings are in `../agent-tutor-spike/FINDINGS.md`. Where the two disagree, the
findings win — the corrections are folded into the code here and each one is
commented at the point it applies.

Current state: **Phase 0 complete**, plus most of Phase 1 and the Phase 4
builder (§18). A creator can paste source material and get a taught course out
of it; a learner can browse, enrol, read, navigate, and be tutored.

## Run it

```bash
cp .env.example .env          # set ANTHROPIC_API_KEY
pnpm install
pnpm db:push                  # sync the database to lib/db/schema.ts
pnpm seed:db                  # a demo learner, enrolled in whatever is published
pnpm dev
```

`db:push` diffs the live database against the schema and applies the
difference. `db:generate` plus `db:migrate` are still there for when a change
needs to be reviewed as a file, but nothing requires them.

Sign up at `/login?mode=signup`. Creating a course makes you a creator; no
separate application step.

Postgres runs as a **user-owned cluster on port 5433**, not the distribution's
own cluster on 5432. Everything defaults to 5433; if a connection fails with an
authentication error rather than a refusal, it is almost certainly pointing at
the wrong one. Under systemd it is a user service, so it comes up on its own:

```bash
systemctl --user status agent-tutor-postgres
```

`compose.yaml` still runs its own `postgres:17` for the container deployment,
which is a separate thing on its own network and is not what local development
talks to.

Without Docker, point `DATABASE_URL` at any Postgres 17. Without `/dev/kvm`,
leave `SANDBOX_ENABLED=false`: everything works except code execution, which
fails loudly rather than pretending.

On WSL2 you also need `BOXLITE_SECCOMP=false` — kernel
`6.18.33.2-microsoft-standard-WSL2` rejects Boxlite's host-side seccomp filter
and kills the shim with SIGSYS before the VM enters. That toggle does not touch
the KVM boundary; it drops one layer of host-side defence in depth, so it stays
off by default and is opted into per environment, never in production.

To build a course from the Studio, the builder process must be running — the
app cannot write snapshots itself:

```bash
pnpm builder:work             # drains build_jobs, in its own process
```

```bash
pnpm test                     # 75 unit tests, no database or network needed
pnpm typecheck
```

## Creating a course

`/studio` → name it → add source material → **Build**. Sources come from pasted
text, a fetched URL, or uploaded text files.

**Fetching a creator-supplied URL is the platform's real SSRF surface**, and it
is guarded rather than trusted: http/https only; every *resolved* address
checked against loopback, RFC1918, link-local, CGNAT and multicast ranges;
IPv4-mapped IPv6 forms unwrapped so `::ffff:169.254.169.254` cannot slip
through; redirects followed by hand with the check repeated on every hop,
because a public hostname is free to redirect to the metadata endpoint; and
hard caps on time and bytes enforced while streaming. `tests/ingest.test.ts`
covers it offline — 19 assertions, no request issued for anything refused.

The builder plans the
curriculum from an inventory of your sources, then writes each lesson from only
the sources that lesson mapped to. Two passes, because asking for 12 lesson
bodies in one response blows the output budget and degrades badly toward the end.

Measured on a single 4 KB reference document: **12 lessons across 4 phases in
167 s**, published as an immutable v1.0.0 and live in the marketplace.

Nothing is invented — the prompts state that sources are data to summarise, and
a lesson whose mapped sources do not cover an objective is told to leave the gap
rather than fill it from the model's own knowledge.

## Layout

```
app/
  (marketing)/          landing, /courses marketplace + detail, /how-it-works
  (app)/                /dashboard learner home, /goal, /build/[id], /learn/[id],
                        /settings
  (creator)/studio/     Studio: home, /new, and per-course guide, sources,
                        curriculum, review, preview, publish, analytics
  api/session/[id]/turn the one streaming endpoint
  actions/              Server Actions — everything that is not the stream
  globals.css           design tokens: colour, type, spacing, shape, motion
  styles/               chrome, learner, player, studio layers
components/
  arrow-island.tsx      the React / Arrow bridge
  session-shell.tsx     the one client island: rail + reader + tutor dock
  chrome/  learner/  studio/  ui/
lib/
  tutor/                the agent loop, prompt layering, tools, cache telemetry
  sandbox/              two ports (grader, builder), one Boxlite adapter
  course/               snapshot manager, publish, build-log parser, types
  brand/cover.ts        deterministic cover artwork
  studio/               pre-publish review checks, revision queue
  discovery/            marketplace search and browse queries
  db/                   Drizzle schema + migrations
  auth/  progress/  analytics/  notifications/  client/
builder/index.ts        separate process — the ONLY snapshot writer
scripts/seed-course.ts  the hand-built NgRx course. Not part of setup: it
                        needs ../learn-signal-store, which is not in this repo.
                        Run it directly with tsx when those sources are present.
```

## The interface

Two registers over one set of tokens. Learner surfaces are editorial: lesson
bodies set in a serif at a real reading measure, generous whitespace, artwork
that carries the subject. Studio is the same system run denser, because making
is not reading.

Three things are worth knowing before changing any of it:

**Course covers are generated, not photographed.** There is no stock image of
"Row-Level Security", so `lib/brand/cover.ts` resolves each course to one wash,
one motif and one palette, derived from its slug and biased by subject. Same
course, same cover, every time, which is why it is a pure function and has a
test.

**Type is self-hosted.** `/learn` ships `font-src 'self' data:`, and that header
is load-bearing for widget containment, so the four families live in
`public/fonts` rather than on a CDN.

**Generation progress is parsed, not simulated.** `lib/course/build-log.ts`
reads the builder's own log lines into stages. Where the builder cannot say how
far along it is, the screen says so instead of animating a percentage.

## The four things that are load-bearing

**1. Volatile state never goes in the system prompt.** Prompt caching is a
prefix match and the render order is `tools` → `system` → `messages`. The
current lesson goes in a `{"role":"system"}` message appended *after* the
conversation, where a lesson transition invalidates nothing. Put it in `system`
instead and every turn reprocesses the entire history at uncached prices — the
spike measured that construction at a 0.0% hit rate and ~14.8× the input cost.
`lib/tutor/cache.ts`, and `tests/cache.test.ts` guards it: the failure has no
symptom other than the bill.

Verified live against the seeded course — the tutor's own reply cited the state
message ("the system says no running example is chosen yet"), which is the
channel doing its job. Measured stable prefix:

| layer | tokens |
|---|---:|
| 0 — tools | 1,597 |
| 1 — platform prompt | 487 |
| 2 — course layer | 1,465 |
| **stable prefix** | **3,549** |

**Lesson bodies are deliberately not in the prefix.** Inlining all 35 would put
~45,000 tokens in layer 2, charged as a cache write on every new session. They
stay on disk and arrive through `readLesson`, after which they live in the
cached history anyway. A learner covering three lessons pays for three lessons,
not thirty-five. (The 46.7k figure in the spike measured the inline-everything
construction, not this one.)

**2. Snapshot immutability is enforced by the kernel.** The app container mounts
`snapshots/` `:ro`; only the `builder` container mounts it `:rw`. A tutor that is
fully prompt-injected into attempting a write has no tool that can write and no
permission to try with. `lib/course/snapshot.ts` refuses to write outside the
builder role as a second lock for dev boxes where the mount flags do not exist.

**3. One warm sandbox per session, not per submission.** Measured against a real
microVM through the `GraderSandbox` port: **783 ms cold, 32 ms warm** for the
same session. Booting per submission would make boot ~96% of the budget for no
isolation gain — the boundary that has to hold is between learners, not between
one learner's own attempts. `lib/sandbox/boxlite.ts` pools by session id. The
same run confirmed network egress denied, a 2 s timeout enforced against
`sleep 30`, and learner source crafted to break out of the injection shell
contained.

**4. Agent-authored widgets are untrusted, and one of them will break.** The
first widget written during the spike hung the VM outright. The first one
written against *this* code threw at mount — the model used `.key()` on a
template, which is valid `@arrow-js/core` and absent from the sandbox runtime.
Both times the host survived and the learner saw a failure panel rather than an
empty pane, which is what `ArrowIsland`'s boot deadline and error state are for.
The systemic fix was telling `emitWidget` what the VM actually implements.

Verified end to end in a browser against the seeded course:

| claim | result |
|---|---|
| QuickJS/WASM boots under our CSP | mounts, `<arrow-sandbox>` present |
| model-authored source compiles and renders | working list widget, live reactivity |
| `output()` reaches the tutor | arrives as `widget_interaction` |
| a widget cannot impersonate the learner | tutor replied "that was the widget reporting… **not you typing**" |
| a widget survives a page reload | remounted from history and still reactive (`rows 3` → `rows 4` on click) |
| `connect-src 'self'` contains the VM's proxied `fetch` | `securitypolicyviolation`, `violatedDirective: connect-src`, for `example.com` and `api.github.com`; same-origin still reachable |

The CSP result matters because the spike found `fetch` **exposed** inside the
VM while `document.cookie`, `window.location` and `localStorage` were blocked.
Egress containment rests entirely on this header, and it is now measured rather
than assumed.

## Where this departs from the blueprint

| Blueprint | Here | Why |
|---|---|---|
| §9.2 one `Sandbox` port (`write`/`exec`/`dispose`) | two ports — `GraderSandbox.grade()`, `BuilderSandbox.build()` | A session-shaped port invited a session-shaped implementation. Grading and course building share almost nothing: frequency, duration, authority, input trust, network, mounts. |
| §9.2 / §16 CubeSandbox as a compose service | Boxlite, embedded; no sandbox container, `/dev/kvm` passed to `next` and `builder` | CubeSandbox was chosen at v0.1.1 and is now a five-component cluster platform. Boxlite is a library with a Node SDK. It is *not* faster than Docker — it buys a hardware boundary on both paths and one runtime instead of two. |
| §9.3 30,000-token course layer, 6–7× saving | 3,549-token prefix; lesson bodies read on demand | Measured, not assumed. §9.3 and the spike both assumed the curriculum lives *in* the prompt; it lives on disk and arrives through `readLesson`. Re-run before these numbers inform pricing. |
| §10.3 `sandbox({source, state, events}) → {el, dispose}` | `sandbox(props, events?, hostBridge?) → ArrowTemplate`, mounted by calling it | The blueprint's sample does not compile. There is no `state` prop (context enters via the host bridge, as a one-shot async pull), one `output` channel rather than named events, and no dispose handle. |
| §10.3 "the agent emits Arrow" | the agent emits a **subset** of Arrow | The sandbox VM ships a reimplemented runtime, not `@arrow-js/core`. It exports only `component`, `html`, `nextTick`, `onCleanup`, `pick`, `reactive`, `svg`, `watch` — no `computed`, and `.key()` lives on component calls rather than on `html` templates. A model that knows Arrow writes valid Arrow this runtime cannot execute, so `emitWidget` states the surface explicitly. |
| §15.2 CSP as defence in depth | CSP `connect-src 'self'` as a load-bearing control | `fetch` is EXPOSED inside the widget VM — `document.cookie`, `window.location` and `localStorage` are not. A model-authored widget has real network egress, and this header is what contains it. |
| §12.1 no `session_messages`; `courseSnapshots.s3Key` | `session_messages` added; `snapshot_path` replaces `s3Key` | §9.1 rebuilds history from a table §12.1 never defined. §11.3 moved snapshots to the filesystem. |
| Appendix A `(creator)/courses/` | `(creator)/studio/` | Route groups add no path segment, so it collided with `(marketing)/courses/` and the build failed. |
| §19 Arrow "ecosystem is small" (Medium) | lower | Arrow reached 1.0 in June 2026 and was explicitly recast as a UI framework for agent-authored code. |
| §19 CubeSandbox "very young" (High) | replaced; the open risk moved | The remaining unknown is not sandbox choice, it is harness speed: a Vitest run is plausibly 1–5 s against a 7 ms exec, so the harness is the entire latency budget. |

## Not built yet

Known gaps found while verifying, not yet fixed:

- **PDF and git sources.** `courseSources` models both; `lib/course/ingest.ts`
  handles pasted text, fetched URLs and uploaded text files. PDF is refused
  outright rather than half-supported — naive extraction produces gibberish that
  would poison a course with no visible error.
- **Publish-time widgets are never rendered.** `readWidget` exists and the seed
  course ships one in the snapshot, but nothing calls it — only the tutor's
  runtime `emitWidget` path reaches the pane.
Not in this repo: OAuth; Stripe, pricing and payouts; the Monaco editor and a
learner-facing exercise submission UI; quizzes; course refresh (re-running a
build when sources change).

- **Lesson content cannot be edited in place.** Snapshots are immutable and only
  the builder writes them, so Studio's curriculum workspace collects changes as
  instructions for the next build rather than editing what learners are reading.
  Reordering is a proposal, marked as one, and applied by building a new
  version. A true inline lesson editor needs a draft-content store the schema
  does not have.
- **Marketplace search is unranked.** `lib/discovery` matches case-insensitively
  over name, description and tags and orders by recency. That is all it claims
  to do; ranking belongs in the database once there is traffic to rank against.

The seed course was written by hand, which is the point — Appendix B validates
the builder by having it reproduce those same 35 lessons from the same sources.
