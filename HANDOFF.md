# Handoff

State as of **2026-08-31**. Read `README.md` first for what the thing *is*; this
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

## Two environment quirks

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
thing finished was the **exercise submission UI** — a Monaco editor in the
lesson pane, wired to `evaluateExercise` through the grader, drawing per-test
results under the editor while the tutor talks about them in the dock.

**The database was reset deliberately on 31 Aug and holds one course** — the
hand-built NgRx SignalStore, 35 lessons — plus the demo learner and the seed
creator. `pnpm db:reset --yes` gets back to exactly that state.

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

## The answer channel, and what is unverified about it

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

**None of the model-facing half is verified.** The Anthropic account is out of
credits — `live-turn.sh` returns `credit balance is too low` — so no tutor turn
has run against any of it. What IS verified: 136 unit tests, typecheck, the
whole app serving (`http-checks.sh` all green), and the reset end to end. What
is NOT: whether the tutor actually reaches for `emitWidget` more often, whether
it writes a working quiz from the recipes, and whether an answer round-trips
through a real session. Do that first, with `live-turn.sh`, before building on
any of it.

Two numbers to take while doing it, since both changed and neither was measured:
`session.measurePrefix()` for the cached prefix — the README's 3,549 is stale,
the tools and layer-1 strings both grew substantially — and words per turn out
of `session_messages`, which is what the length budget is supposed to move.

## Next candidates

1. **A gradeable harness image.** The submission path is complete and per-test
   parsing is proven, but no course on this machine can produce per-test rows:
   the seeded snapshots pin a stock `node:22-alpine` with no `test:harness`
   script, so a submission comes back `crash` with the npm error as its output.
   Either bake an image that emits `AGENTTUTOR_RESULT:`, or wire
   `Exercise.testCode` — the field exists in the schema and in the snapshot
   format, and nothing reads it. Given the measurement above, bake `node --test`
   and not Vitest. **This was the agreed next piece before the widget work
   jumped the queue.**
2. **Course refresh.** `courseSources.contentHash` exists to detect changed
   sources; nothing uses it. Re-running a build when sources move is §8.3's
   one-click refresh and is mostly wiring over machinery that already works.
3. **Do NOT teach the builder to ship widgets.** Widgets are the agent's medium,
   not the course's: written for one learner about the thing they are stuck on,
   not frozen into a snapshot for everyone. Adding widget authoring to
   `lib/course/builder.ts` would freeze model-authored executable code into an
   immutable snapshot reviewed once at publish, where the runtime path is
   contained per session. The same argument is why `Quiz`/`QuizQuestion` and
   `quiz_results` are still deliberately unused now that the tutor can ask a
   question itself.

Full list of known gaps is at the end of `README.md`.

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
- A submission comes back `crash` with no output. No course here pins a harness
  image that has a `test:harness` script, so there is nothing to run. The
  grading path itself is fine — see the next candidate above.
