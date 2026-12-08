# Handoff

State as of **2026-12-08**. Read `README.md` first for what the thing *is*; this
file is about picking the work back up.

## Bring the stack up

Everything runs in **WSL (Ubuntu-26.04)**, not on Windows. The Windows checkout
at `C:\Git\agent-tutor` is the authoritative git worktree; `~/agent-tutor` in
WSL is a clone whose `origin` points back at it, so commits flow Windows → WSL
with `git pull`.

```bash
wsl.exe -d Ubuntu-26.04 -e bash ~/.agent-tutor-scripts/up.sh
```

That script starts Postgres, applies migrations, starts the dev server, and
starts the builder worker. Then:

- app — http://localhost:3000, sign in `learner@agenttutor.local` / `agenttutor-dev`
- Postgres — **port 5433**, user-owned cluster at `~/pgdata` (not the apt one on 5432)
- builder worker — `pnpm builder:work`, without it Studio builds queue forever

**Postgres now starts itself.** It runs as a systemd *user* service,
`~/.config/systemd/user/agent-tutor-postgres.service`, which brings the 5433
cluster up with the WSL session. Nothing to type after a restart:

```bash
systemctl --user status agent-tutor-postgres     # check
systemctl --user restart agent-tutor-postgres    # if it ever needs a kick
```

A user service rather than a system one because enabling it needed no sudo. It
starts with the first WSL session rather than at boot; `sudo loginctl
enable-linger $USER` would make it start with the distro itself.

The dev server and the builder still do not survive a restart. Start them with
`pnpm dev` and `pnpm builder:work`.

Other helper scripts in `~/.agent-tutor-scripts/`: `restart-builder.sh`,
`http-checks.sh`, `post-restart.sh`, and `sync-src.sh` — an rsync of the Windows
worktree into the WSL clone for the edit/reload loop, so iterating does not cost
a commit and a pull each time. Commit on Windows and `git pull` in WSL to make
it authoritative again.

`up.sh` still runs `pnpm db:migrate`; `db:push` is the documented setup step
now, and either one leaves the schema correct.

**`up.sh` pulls `origin master`, and the work is on `redesign/product-and-studio`.**
Run as-is on this branch it merges master into the WSL clone. Until the branch
lands, start the pieces by hand or edit the pull line first.

## Three environment quirks

**Node needs the system CA bundle to reach the API.** Corporate TLS inspection
re-signs `api.anthropic.com` with the `Buehler AG SSL CA`. curl trusts it through
the system store; Node uses its own bundled roots and fails every call with
`Connection error.` → `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, which reads like a
network outage. `NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt` fixes
it, and is now exported by `wsl-env.sh` and `up.sh`. It is read once at process
start, so it cannot go in `.env`, and a dev server started from a bare shell
without it will fail every tutor turn and every prewarm.

**`BOXLITE_SECCOMP=false` is required on this kernel.** WSL2
`6.18.33.2-microsoft-standard-WSL2` rejects Boxlite's host-side seccomp filter
and kills the shim with SIGSYS (exit 159) before the VM starts. It does not
touch the KVM boundary — it drops one layer of host-side defence in depth, so it
stays opt-out and must never be set in production.

**Driving WSL from Windows:** use Git Bash, not PowerShell —
`MSYS_NO_PATHCONV=1 wsl.exe -d Ubuntu-26.04 -e bash <script>`. PowerShell mangles
`$` and backslashes when bash is inlined, and `/tmp` is wiped between
invocations, so helper scripts must live under `~`.

## Where the work stopped

Phase 0 complete, most of Phase 1, and the Phase 4 Course Builder. The last
thing finished, on 8 Dec, is **grading that actually grades**: exercise tests
ship in the snapshot as `testCode`, a grader image bakes the course's packages
and a `node:test` harness, and a submission comes back as per-test rows with
assertion messages. Full account in `README.md` under "What grades it".

Verified: `pnpm grader:image` builds the NgRx image without Docker in ~10 s,
reproducibly, and its self-test passes 4/4 through the real port.
`pnpm check:exercises` grades both seed exercises: each reference solution
passes 6/6, each starter fails 6/6. A buggy submission sent as a real
`exercise_submit` turn came back as six rows, four failing, and the tutor
explained each from its message. Not verified: the exercise panel drawing those
rows. No browser was connected; the event shape is the one it already consumed.

**The seed course is now v1.1.0**, adding the tests, reference solutions and
the new image pin. The dev database holds both 1.0.0 and 1.1.0;
`pnpm db:reset --yes` seeds 1.1.0 only. **Grading needs the image built first**:
`data/images/` is gitignored and survives a reset, so it is once per machine.
Rebuild it after any change under `grader/`.

That reset closed the "deleted courses keep coming back" problem, which was
three compounding causes and no caching at all:

- `.next/standalone` was a complete second app with its own `.env` on port
  **5432** and its own `data/snapshots`, holding the Postgres RLS course this
  file used to record as lost. It was on disk the whole time. `SNAPSHOT_ROOT`
  and `UPLOAD_ROOT` now refuse to resolve inside a `.next` directory.
- `publishSnapshot` upserted the `courses` row, so any builder job or seed run
  holding a stale id recreated the course, published. It now refuses unless the
  caller passes `create: true`.
- `currentVersion()` listed the snapshot directory rather than reading
  `course_snapshots`, so an orphan tree stayed readable. It is the builder's
  version counter now; anything user-facing goes through `publishedVersion` in
  `lib/course/owner.ts`.

There is a real **delete** in Studio now (under Publish, confirmed by typing the
slug). It deletes rows and uploads; the snapshot tree is reaped by the builder
at startup or via `pnpm builder reap`, because the app mounts that tree `:ro`.

**The agent-built Postgres RLS course is gone for good.** Its snapshot was
deleted with the rest of `.next`; it came from a pasted document that was not
kept, so rebuilding it means pasting sources into Studio again.

**The sandbox is now on.** `SANDBOX_ENABLED=true` and `BOXLITE_SECCOMP=false`
are set in the WSL `.env`; grading actually runs. Turn it off and submissions
fail loudly, which is the designed behaviour, not a regression.

## What the harness measurement found

`scripts/measure-harness.ts`, through the real `GraderSandbox` port. The full
table is in `README.md`; the short version:

- Warm exec is **7-15 ms**. Cold boot is **593 ms**. Both match the spike.
- `node --test` over four tests is **154 ms** — the harness is **90%** of a warm
  submission.
- `vitest run` over the same four tests is **767 ms** — **5× the built-in
  runner**, and **98%** of the submission.

So the last §19 risk is closed, and the answer is that runner choice is the only
lever that matters. Nothing about the sandbox is worth tuning.

Two things fell out of it that are worth knowing before touching the grader:

- **`npx` on a network-denied box hangs, it does not fail.** `runCode` runs
  `npx tsx main.ts`. Against an image without `tsx` baked in, that sits for the
  full 20 s timeout and returns looking like slow learner code. Anything the
  image is missing costs a stall, not an error.
- **Vitest cannot be measured through the port** — grader boxes have network
  disabled by design, and nothing here has it in an image. The script builds a
  separate lab box with egress to the registry for that one number, and needs
  `diskSizeGb: 8` on it or npm dies `ENOSPC` partway through the install.

## The answer channel, verified live on 8 Dec

A widget can now ASK. `output({type:'answer', data:{prompt, answer}})` becomes a
`widget_answer` turn attributed to the learner, which the tutor is told to treat
as a real reply. `interact` no longer costs a turn and is delivered as context
on the next answer; `complete` and a boot failure both reach the tutor; an
answer arriving mid-stream is queued rather than dropped. `emitWidget` takes a
`slot`, and `exercise` mounts it inside the exercise panel. Full account in
`README.md` under "The interface".

The prompt and the tool description were rewritten to match — a length budget in
layer 1, the ASK job spelled out, and four tested recipes behind
`readReference({what:"widget_recipes"})` rather than in the cached prefix.

**The model-facing half now works against the API.** Credits are back. Four
turns ran against a fresh session through the real turn endpoint
(`~/.agent-tutor-scripts/wturn.sh`, which, unlike `live-turn.sh`, prints widget
events and saves their source to `~/live/`):

| turn | tools | widget | words |
|---|---|---|---:|
| "I have just read lesson 1. Check whether it landed." | readLesson, readReference(widget_recipes), emitWidget | multiple choice: how often does a `computed` body run | 54 |
| `widget_answer`, deliberately wrong | emitWidget | live demo: hand-rolled dirty flag, run counter | 150 |
| (aborted at the first tool round, see below) | readReference | — | — |
| "my connection dropped, TodoStore" | updateProgress, emitWidget | multiple choice, TodoStore shape | 83 |

- **It reaches for `emitWidget` unprompted.** "Check whether it landed" never
  mentions a widget; it pulled the recipes and asked through one.
- **It writes from the recipes.** Both quizzes are the multiple-choice recipe
  adapted, and the live demo stays inside the runtime surface: only `html` and
  `reactive`, no `computed()`, no `.key()`, all writes in handlers.
- **An answer round-trips.** The wrong answer was treated as the learner's; it
  said "Not quite — it's 1", explained why, and built a widget to drive.
- **The length budget mostly holds.** 54 and 83 words. The 150-word turn closes
  with a paragraph restating the rule ("That's the whole rule…"), which is the
  recap layer 1 forbids.

**Still unverified: that those widgets mount.** The Chrome extension was not
connected, so nothing rendered them. Their source passes the rules
`tests/widget-recipes.test.ts` applies, which is static. Open `/learn` as the
demo learner. The session is still active and its newest widget remounts from
history.

**Closing the tab mid-turn is safe.** The worry was that the generator yields
between persisting an assistant `tool_use` row and its `tool_result`, and a
dropped connection there would leave an unpaired `tool_use` and 400 every later
turn. Tested by aborting at the first `tool` event: the server finished the tool
round, wrote the result, then stopped at the next API call. The next turn worked
and answered the abandoned question.

**A turn that fails at the API leaves the learner's row behind.** `prompt()`
appends the user message before calling the model, so a failed call (credits,
TLS) leaves it unanswered and the next turn sends two consecutive user
messages. The API merges them and the tutor answers both, so it is not broken,
but a retried question arrives twice. The two sessions it produced here were
closed by hand.

Measured, replacing the stale README numbers:

| layer | Aug (README) | now |
|---|---:|---:|
| 0 — tools | 1,597 | 2,733 |
| 1 — platform prompt | 487 | 1,612 |
| 2 — course layer | 1,465 | 1,465 |
| **stable prefix** | **3,549** | **5,818** |

The first call of a session writes ~5.85k, and every call after it reads the
whole history (83-87% hit). Caching is doing its job. The `[cache] … costs
~14.8x` warning in `dev.log` on a session's first call fires when no prewarm ran.
A cache write, not a miss.

**`/learn` was 500ing on reload for any session with a tutor reply in it.**
`Markdown` called `DOMPurify.sanitize` during server rendering, where DOMPurify
has no DOM and therefore no `sanitize`. It went unnoticed because the August
reset left no tutor replies to render, and the lesson pane loads client-side.
Studio's preview server-renders a lesson through the same component and had the
same crash. Fixed in `components/markdown.tsx`: the server and hydration pass
render the source as escaped text, and the browser swaps in sanitized HTML.
`tests/markdown-ssr.test.ts` fails on the old component.

## Next candidates

1. **Look at the exercise panel with real rows in it.** Open lesson 11 in the
   browser, submit something wrong, and check the per-test table. It has only
   ever drawn the single-row fallback. Cheap, and the last unverified piece of
   grading.
2. **Make the builder write graded exercises.** Builder-made courses still get
   exercises with no `testCode`, pinned to a stock Node image, so their
   submissions come back `crash`. The builder should write `testCode` and
   `solutionCode` and run `check:exercises` before publishing: a solution that
   fails or a starter that passes is a broken exercise. It also needs an image
   for the course's packages, either by picking a known one or by building from
   a generated `grader/images/<course>/package.json`. That last part is the real
   design question: whether image builds happen per course or per stack.
3. **Course refresh.** `courseSources.contentHash` exists to detect changed
   sources; nothing uses it. Re-running a build when sources move is §8.3's
   one-click refresh and is mostly wiring over machinery that already works.
4. **Do NOT teach the builder to ship widgets.** Widgets are the agent's medium,
   not the course's: written for one learner about the thing they are stuck on,
   not frozen into a snapshot for everyone. Adding widget authoring to
   `lib/course/builder.ts` would freeze model-authored executable code into an
   immutable snapshot reviewed once at publish, where the runtime path is
   contained per session. The same argument is why `Quiz`/`QuizQuestion` and
   `quiz_results` are still deliberately unused now that the tutor can ask a
   question itself.

Full list of known gaps is at the end of `README.md`.

**Other sandboxes, looked at on 8 Dec and not adopted.** qbox is a self-hosted
Firecracker control plane with a Python SDK, marked alpha: it would turn an
embedded library into a service to run. microsandbox is the real alternative:
the same shape as Boxlite (no daemon, a Node SDK, OCI images, secrets that never
enter the VM), claiming <100 ms boot, but self-described beta with breaking
changes. Its pages do not state a full network-off switch, process limits, its
file-write API, local OCI layouts, or WSL2. Boot is not where the time goes
(the harness is 90-98% of a warm grade), and only `lib/sandbox/boxlite.ts`
names the runtime. Revisit if Boxlite stalls; the test would be
`measure-harness.ts` against it, plus booting `data/images/` layouts.

## Traps

**Never add a `loading.tsx` to `/learn`.** On Next 16.3.2 with Turbopack it
leaves the page unhydrated on a hard load: complete server HTML, React attached
to `<html>` and `<body>` and nothing below, no console error, no dev overlay,
no failed chunk. The reading pane sits on its skeleton and every control is
inert; client-side navigation into the route works fine, which is what makes it
read as a data problem. Reproduced with a three-line fallback, under
`next build` as well as `next dev`, and with the CSP header off. The page file
carries the full account so nobody re-adds it.

**Class names are global.** All four stylesheets are imported in
`app/layout.tsx`, so `app/styles/*.css` share one namespace. The learner's code
editor was laid out by Studio's `.editor` rule — a two-column grid — and came
out a third of its width. Grep the other sheets before naming a new class.

**`.next` is a second application, not a cache.** `output: "standalone"` writes
a complete app under it, including a copy of `.env` frozen at build time. Run
`node .next/standalone/server.js` — the command the Dockerfile uses — and you
get a server on a different database with a different snapshot tree, both
gitignored. Half a day went into "deleted courses keep coming back" before that
was found sitting on disk. `pnpm db:reset` deletes `.next`, and both roots now
throw at startup rather than quietly resolving inside it.

**`next dev` over a `next build` output looks exactly like the bug above.**
`pnpm build` and `pnpm dev` share `.next`, and starting the dev server on a
production build produces the same symptom — a complete page that never
hydrates. `rm -rf .next` between them. Half an hour went into re-diagnosing a
bug that was already fixed because of this.

**The builder's tool output is not validated by the schema.** A forced tool
call guarantees the tool was called, not that the arguments match their declared
types. The planner declared `tags` as `string[]` and returned one
comma-separated string; it went into a `jsonb` column, into the snapshot, and
surfaced two layers later as `course.tags.join is not a function` in the Studio
layout and `persona.expertise.join is not a function` in `buildCourseLayer`,
which took the whole session page down. `normalizePlanLists` in the builder and
`asList` in the snapshot reader now coerce on the way in and on the way out —
the second because snapshots published before the fix are immutable and still
on disk.

**`--silent` hides the reason.** The grader runs
`npm run --silent test:harness`, and when the harness entrypoint is missing npm
fails without saying why, so the learner gets "crashed" and an empty output
panel. The same flag wasted the first run of `measure-harness.ts`.

## Things that will look like bugs and are not

- On a hard reload, chat messages show as raw markdown for one frame before
  they format. The server cannot sanitize HTML, so it sends text and the browser
  formats it once it can. See `components/markdown.tsx`.

- The rail lesson list is navigation only. Clicking a lesson changes what you
  *read*; it does not change progress. Progress is the tutor's to write.
- The reading pane follows the tutor until you click a lesson yourself, then it
  stops following. That is deliberate.
- A widget's own state resets on reload. It only ever existed inside the VM; the
  source is rehydrated from history, the state is not.
- A widget stops showing when you navigate to another lesson. It records the
  lesson it was written for and is not drawn over an unrelated one — it used to
  stay pinned to the top of the pane claiming to have been "built for you just
  now" above a lesson it had nothing to do with.
- Dragging a slider in a widget produces no reply. `interact` is telemetry and
  deliberately costs no turn; the tutor sees the most recent one as context when
  the learner next answers something.
- Two `Encountered a script tag while rendering React component` errors appear
  in the console on every page. They come from `app/layout.tsx:33` — the
  `THEME_BOOTSTRAP` inline script that sets `data-theme` before first paint —
  not from the widget sandbox, which is where they first looked like they came
  from. The script does its job on the server-rendered HTML; React is warning
  that it will not re-run on a client render, where the theme is already set.
  Noisy rather than broken, and it warns only in development.
- A submission comes back `crash` with no output. Either the exercise has no
  `testCode` (anything builder-made) and its stock image has no
  `test:harness`, or the course's grader image has not been built on this
  machine. The stderr names which: "has no /opt/agenttutor/grade. Build one
  with pnpm grader:image" is the second.
- The first submission in a session takes 1.5–2 s and the rest about 0.5 s.
  The first one boots the box. A warm grade is mostly Angular loading — see
  README.
- A session started before 8 Dec still grades with no per-test rows. It is
  pinned to seed v1.0.0, which has no tests and the stock image. Sessions keep
  the version they opened with.
