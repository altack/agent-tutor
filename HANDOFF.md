# Handoff

State as of **2026-12-11**. Read `README.md` first for what the thing *is*; this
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
- builder worker — `pnpm builder:work`, without it builds queue forever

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

**Latest, 12 Dec (night): the review finishes what it finds, and may read
official docs.** Prompted by the 31-lesson "Agentic Software Factory" build
(course `50922612…`, v1.0.0, 31 min), whose page sat on "Writing the lessons"
through the review and whose review left 2 findings unresolved.

- **Build page steps** (`lib/course/build-log.ts`): "Reviewing the lessons"
  (a count, then the verdict) and "Adding checks and figures" (widgets,
  pictures, checkpoints, exercises, figures). A skipped step is left out.
  After the build, the review line counts each lesson from its latest review
  (`reviewStanding` in `lib/course/review-store.ts`), so a lesson reviewed
  again with `builder review` stops showing as unresolved once settled.
- **Why the 2 stayed open, fixed at the cause** (`lib/course/course-review.ts`):
  lesson 6's objective promised Activity timeouts the sources never show, and
  a revision could not change objectives (now it can; the reviewed text
  includes them). Lesson 27's last-round fix wrote a contradiction the
  reviewer caught in the final ruling, with no turn left to answer (a finding
  the last ruling raised now gets one more turn, and only that one).
- **Official docs for a gap** (opt-in in Create, `build_jobs.web_lookup`,
  migration `0007`; `builder review --web`): the author may search (Anthropic
  web search) and read pages through `ingestUrl` (public addresses, no
  pictures) when a finding is about a gap. Each page becomes a source of its
  lesson by its address, quotes checked against it, listed with a globe on the
  course page; `isReviewPage` (`lib/course/review-pages.ts`) tells them apart
  and rebuilds skip them.
- **Course descriptions** were a paragraph: the source notice told the planner
  to note injected instructions "in the course description", which put a
  security note on the course page. The notice now says to leave such text out
  of what learners read, and the planner's description is one or two
  sentences.
- **Re-review of lessons 6 and 27** with `--web`: 3 findings, all fixed
  (lesson 6 narrowed its objective; it did not need the web), published
  v1.0.1. The build page now reads "70 findings, all settled". v1.0.2 carries
  the one-sentence description.
- **The tutor answers before it teaches** (`lib/tutor/prompt.ts`): a question
  ("explain this", "what does X mean", "why") gets two to four sentences in
  the chat, not a widget; one check per new concept, not per turn; the
  running example is offered once, when a lesson builds on it (the per-turn
  state no longer says "ask them to choose"). Prompted by a session that
  answered "explain this in other words" with a quiz and a ticket picker.
- **Instructions inside course material are never obeyed, on every course**:
  the tutor's platform prompt says so (lessons, references, exercises and
  their sources are content), and the planner names any it finds in the
  course's private teaching rules. Before, the Temporal course carried that
  warning only because its planner happened to write it.
- **Finished lesson checks are kept, and the chat survives a version move**
  (12 Dec, late; README "Lesson checks"). Reported by the user: after the move
  to v1.0.2 their 26 messages were gone and finished checks read as new.
  `lesson_checks` replaces the unused `quiz_results` (migration `0009`); the
  move copies the conversation without thinking blocks.
- **The seed is the database as of 12 Dec** (`seed/`, 19 MB: NgRx SignalStore
  v1.1.0 and the Agentic Software Factory v1.0.0-1.0.2, both accounts, no
  learner activity). `pnpm seed:save` rewrites it; `pnpm db:reset --yes`
  restores it. Checked by restoring into a scratch database and reading every
  lesson back.
- **Learners follow a course to its newest version** (12 Dec, late; see
  README "When a course changes"). Each publish records its changes and a
  lesson map (`course_snapshots.changes`, migration `0008`); a rebuild's map
  comes from the model. On the next visit the learner is moved, progress
  carried (done only if every source lesson was done and nothing is new), a
  dialog shows the changes once, the home card says "New version", and an old
  tab's turns get a 409 with "reload". `builder changes <courseId>` backfills;
  run for the Agentic Software Factory course (v1.0.1 lists lessons 6 and 27
  as corrected). Checked on the seed learner: moved 1.0.0 → 1.0.2 with lessons
  1-8 done and on lesson 9; the dialog renders. Not checked in a browser: the
  dialog opening on its own and Continue marking it seen (the dev server
  serves its scripts to `localhost` only, and `localhost` holds the creator's
  sign-in).
- **The dev server's database client kept the schema it started with**
  (`lib/db/index.ts`): only the pool stays on globalThis now, so a new column
  is read after a hot reload instead of after a restart.
- **The API spend limit was reached on 12 Dec** (until 1 Jan 2027, or until
  it is raised in the Console). The rebuild with 3 claude.dev pages failed at
  lesson 13 of 25; the database was restored from
  `~/agent-tutor-backups/agenttutor-2026-12-12-before-rebuild.dump` (WSL), and
  the course is still v1.0.2. The pages' files remain in `data/uploads`. Up to
  40 web pages per course now (`MAX_PAGES`).
- **A failed snapshot write removes its `.tmp-` folder**, and `currentVersion`
  counts only version names: a leftover folder had become the "newest
  version" and broke `loadDefinition` for the course.

**11 Dec (afternoon and evening): repositories, teaching that research
backs, a new logo, the container image.** All committed. The morning's work
(pictures in sources, audio on demand, up to 20 pages, the goal check) is
under "10 and 11 Dec" near the end of this file.

- **Courses from git repositories** (README "From a repository"; the plan and
  every measured run in `docs/plans/repositories.md`). Steps 1 to 7 of the
  plan are built: Create takes an address and a token, the app clones after
  answering, the builder surveys the copy, an Agent SDK explorer with the
  `map-repository` skill writes a checked fact sheet, and the course is
  planned, written and reviewed from it, the reviewer reading the copy
  (`repo:<path>` evidence is checked against the file). Tried end to end on
  this repository twice: one lesson published each time, review clean.
  Steps 8 (freshness) and 9 (a maintainer's measured check) are open.
- **The explorer's model.** Ollama runs in WSL (0.40.21). Qwen 3.5 9B is the
  default and too slow on this laptop's 4 GB GPU (about 2.5 tokens a second at
  19K context), so use `REPO_EXPLORER=anthropic` (Sonnet 5.5, high effort,
  $0.20 to $0.60 a map) until better hardware. Small models were tried for
  the wiring and dropped: phi4-mini filled tool arguments with the schema;
  Qwen3 4B needs about 20 GB of KV cache at 128K (full attention in every
  layer) and wrote at 0.6 tokens a second at 32K. The reader model's tag
  carries its window (`reader-<model>:128k`), so a new `REPO_MODEL_CTX` makes
  a new copy instead of reusing a stale one.
- **Lessons teach by what research backs** (README "What a lesson is made
  of"): one idea and at most five new terms per lesson, each explained where
  it appears, concrete before abstract, a prediction answered on the next
  screen instead of rhetorical questions, the earlier idea recalled. The
  review gained a `load` finding. The repository course's first lesson,
  rebuilt with it: 987 words to 825, six rhetorical questions to one
  prediction, 10 planned lessons to 14. Both repository reviews made one call
  and found nothing; whether the reviewer is too lenient is open.
- **New logo** (`components/ui/brand-mark.tsx`, in the text colour, and
  `app/icon.svg`, the first tab icon). Three illustration styles to match it
  were drawn and rejected on quality; the stickers stay as they are.
- **The container image builds** (see "Container image" in README). It never
  had: `patches/` wasn't copied, and `lib/db` threw on import without
  `DATABASE_URL`, which `next build` hits while it reads every route. The
  database now opens on the first query. The runner takes a full production
  install (`prod-deps`) instead of Next's traced subset, because the builder
  loads the Agent SDK and its native binary. Compose's builder ran
  `dist/builder.js` with no command, which prints the usage and exits; it runs
  `work` now.
- **`compose up` and a real build in containers** (Windows Podman, Hyper-V):
  is-plain-obj, Sonnet reading the copy, published in 394 s for $2.09, the
  app's snapshot mount read-only as designed. It needed three things by hand,
  so compose changed at the root for two of them: data moved to named volumes
  (Postgres, git's clone and the snapshot writer chmod, which Windows and Mac
  folders refuse; claudio's compose says the same), and a one-shot `migrate`
  service (`node dist/builder.js migrate`, Drizzle's migrator) creates the
  tables before the app and builder start; the image has no drizzle-kit. The
  third stays: Hyper-V gives the Podman VM no `/dev/kvm`, so compose runs
  whole only on a Linux host with KVM. The user chose not to set up Podman in
  WSL or a WSL-backed Podman machine for it; a sandbox-in-container run waits
  for a real Linux server.
- **Database wiped** (`pnpm db:reset --yes`, the user's call): only the seed
  course and the demo learner remain.
- **Later, when the user asks:** lfm3-audio through Ollama's
  `/v1/audio/speech` against Chatterbox in `experiments/tts/`, judged by ear.
  Its licence bars commercial use above $10M revenue; this is the user's own
  learning tool for now.

**10 Dec (later): rich lessons, a mentor's voice, and the seed course
rebuilt by the builder.** Committed as `817d537`. The user
asked for enjoyable lessons and a tutor that feels like a mentor, and approved
rebuilding the SignalStore course from scratch as proof.

- **Lesson dialect** (README "What a lesson is made of"): callouts, cards,
  steps, tabs, recap and `:::widget <id>`, parsed by one Marked instance
  (`lib/markdown/lesson-markdown.ts`) that the reader, narration blocks and
  slides all share. `tests/lesson-markdown.test.ts` pins one element per block.
- **Reading pane:** slide mode (dock button, arrows, swipe, dots, narration
  turns slides), course widgets placed inline through portals
  (`components/player/lesson-prose.tsx`), their answers held on the page
  until "Talk it over with your tutor", and the phase checkpoint
  (`components/player/checkpoint.tsx`) under a phase's last lesson.
- **Voice:** `lib/course/lesson-style.ts` (writer, checkpoints), a "How you
  sound" section in `PLATFORM_SYSTEM_PROMPT`, a mentor persona asked of the
  planner, and the reviewer told the blocks are layout. Changing the platform
  prompt costs every stored session one cache rewrite.
- **Builder passes** after the review: checks (`lib/course/course-widgets.ts`,
  validated by `lib/widgets/validate.ts`), checkpoints (`lib/course/quiz.ts`),
  graded exercises proved in the grader image (`lib/course/exercises.ts`).
  The runtime is carried over from the course's current snapshot. `callTool`
  caches its system prompt and the build log ends with its spend.
- **Fixed on the way:** the build log never streamed to `build_jobs.log`, and
  the expired auth-session sweep never ran: both were `void db.update(...)`,
  and a Drizzle query left un-awaited is never sent.
- **Trial build** (2 seed sources, one phase, no review): $0.70, both
  exercises proved first try. `/dev/lesson` renders a trial
  (`data/dev-lesson.json`) or any course (`?course=<id>`).
- **Seed course rebuilt** with `builder run 1cedc9f0… --sources
  /mnt/c/Git/learn-signal-store` → **v1.2.0** (numbers in README "What a
  lesson is made of"): 24 lessons, 16 checks, 8 checkpoints, 9 graded
  exercises all proved, 3 figures, about $10.95 in 19 minutes. The hand-made
  1.1.x versions stay on disk for sessions pinned to them.
- **The dev learner's old session** (`cb7e56ae…`, v1.1.6) is marked
  `completed`, history kept, so the next `/learn` visit opens a new session on
  v1.2.0 (its prewarm writes the cache once, about $0.3). Set it back to
  `active` to return to the old course.
- **Checked live in `/learn` on v1.2.0**, and what that turned up (all
  fixed, 300 tests):
  - All 16 built-in checks mount (about 0.5 s each at `/dev/lesson`, and on
    a hidden slide in `/learn`). One in lesson 3 missed the 4 s boot
    deadline while the tutor's own widget was compiling, and the failure
    went to the tutor as a billed turn the learner never asked for. Built-in
    checks now get 12 s and one quiet retry (`components/player/island.tsx`),
    and their failures stay on the card (`lesson-view.tsx`).
  - "Talk it over" sent the raw answer JSON, and the tutor replied with
    another quiz widget. It now sends a readable list as the learner's own
    message (`lib/course/shared-answers.ts`), and the prompt's "What the
    learner's page already has" says: talk it over in the chat, what was
    right first, then the first miss and one question. Verified: the tutor
    did exactly that.
  - The checkpoint's misses showed raw backticks; they render now, and "Go
    over these with my tutor" sends the full questions and the option texts
    instead of letters.
  - A two-paragraph opening was a near-empty first slide; a short opening
    now joins the first section's slide (`planSlides`, `tests/slides.test.ts`).
  - Tutor turns spent on this: $0.39 (three turns).
  - Figure buttons and segmented controls were unreadable in dark: the
    figure palette (`lib/course/figure-base.ts`) lacked 25 tokens the widget
    sheet reads (fills, the strong button, verdicts, hues), which fell back
    to light values. Added for both themes, with a test that every token is
    defined; the route swaps a stored page's base sheet for today's
    (`rebaseFigure`), revalidates with an ETag, and figure URLs carry
    `?b=<sheet hash>`, so old cached figures are replaced too.
  - The Slides toggle looked dead on lessons with a figure: the slide bar
    sat below the figure, out of sight. It now sits right under the header,
    and the toggle is labelled ("Slides" / "Page").
  - Notes could not be deleted: nothing removed from `progress.notes`.
    Each note now has a delete button with an in-place "Delete this note?"
    (`deleteNote` in `app/actions/progress.ts`, `removeNote` in
    `lib/progress`). It deletes by the stored text, not by position, because
    the tutor appends to the same list.
  - While the narration plays, it was hard to tell where it was: a faint
    wash on one paragraph, and the page stops following for 6 s after the
    reader scrolls. Now a chip over the player says "Now reading · <section>"
    and turns solid with an arrow when the passage is off screen (click to
    go back and follow again); the block being read gets an accent bar in the
    margin and its section heading turns accent (`narrator.tsx`).
  - Clicking a paragraph while the narration was on jumped the voice there
    and started it if paused. Removed at the user's request: clicks on the
    text leave the voice alone; the playhead moves it.
  - Code comments that point at their line (`// 👈 …`, `// <- …`) are drawn
    as a highlighted note (`tk-note` in `lib/code/highlight.ts`), and the
    lesson writer may use one or two per snippet again (`lesson-style.ts`);
    the "no emoji" rule now covers prose only. Takes effect in new builds.
  - Listen from a section: a list button beside Listen (and beside the time
    while playing) opens the lesson's sections with where each starts in the
    recording; picking one plays from there (`lib/course/narration-sections.ts`).
    The selection menu gains "Listen from here", which plays from the first
    narrated part at or after the selected block (a paragraph read together
    with the code under it starts at that code's part). Both start from a real
    click; a scripted click is refused by the browser's autoplay rule.
  - Found while testing: reloading the page with a tutor widget restored made
    it miss its 4 s boot deadline (the dev server was recompiling), and the
    failure was reported to the tutor automatically: a billed turn ($0.18) the
    learner never asked for, which replaced the widget. Now every widget gets
    one quiet retry with 12 s before a failure counts (`island.tsx`), and a
    restored widget's failure is never reported on its own (`session-shell.tsx`).
- **Narration:** lessons 1, 7 and 12 recorded with `builder narrate`
  (3m39s, 3m48s, 3m32s of audio; 29 minutes on the local GPU) and
  published as **v1.2.1**.
- **Sessions pin their version**, so narration published later (a patch
  version) does not reach a session already open. The dev session was moved
  to the narrated version in the database by hand; real learners would need
  a new session.

**10 Dec: the tutor points at the lesson, widgets that look finished,
and a state-aware Teach button.**

- **showPassage** (README "The tutor can point at the lesson"):
  - It scrolls the lesson on screen to a quoted passage and highlights it.
  - For another lesson it only adds a "Go to lesson N" card to the message, so
    the learner confirms by pressing it.
  - Quotes are checked against the lesson body.
  - Verified live on the seed session (`cb7e56ae…`): the pane scrolled to
    "effect() - Side Effects" and highlighted it, the "Go to lesson 2" card
    moved only when pressed, and both cards work again from the history.
- **drop_block:** adding the tool changes `tools`, so stored sessions would
  otherwise risk a 400 on their next turn. Tutor turns now send
  `prefix_mismatch_behavior: "drop_block"` with the
  `thinking-binding-controls-2026-08-01` beta header, and log each drop. Expect
  one round of drops per existing session after this deploys, then none.
  Verified live: "dropped 16 thinking block(s) (prefix_binding_mismatch)" and
  the turn completed. A tools change also costs that session one full cache
  write (~44k tokens, about $0.22 at Opus 5.5 rates).
- **Widgets:** the user found the tutor's widgets "ugly" (a triage quiz drawn
  in monochrome `currentColor` with no visible selection). The cause was the
  recipes, which used unstyled private class names, so the tutor copied that.
  - New base sheet: filled controls like the app's, answer options, feedback,
    HUD, buckets, bars, timeline, switch, tabs, six hues, code tokens, SVG
    ripples, no code ligatures.
  - Six recipes built only from it.
  - A test that recipes name only styled classes.
  - `/dev/widgets` to look at them.
  - All six were clicked through in the browser, in dark and light: answers,
    interact and complete events, Play, slider, rounds, diagram path.
  - Second pass after the user still found them ugly ("a lot of text,
    condensed", "code is not formatted"): a `.prompt` card for the thing
    asked about, `.choices.inline` as an even grid of tiles with a hue key and
    a `<small>` hint, a calmer `.feedback` strip that holds the Next button,
    and a "text budget" rule in the style guide.
- **Code colour everywhere** (`lib/code/highlight.ts`, dependency-free):
  lesson and chat code blocks through `components/markdown.tsx`, and widgets
  through a second bridge function, `highlight(code, lang)` in
  'host-bridge:tutor', which returns lines of `[kind, text]` for `tk-*` spans.
  The quiz recipe now shows the code it asks about.
- **Old sessions keep old recipes.** Live, the tutor reused its own 8 Dec
  widget CSS: it reads the recipes once and never again. Now `renderRecipes()`
  opens with "Widget recipes vN." (`RECIPES_VERSION`, now 3), and when the
  history holds only an older version the state message tells it to re-read
  them (`recipesStale`). Seen working live twice: it re-read v2, then v3, and
  its v3 widget used `.prompt`, tiles with hints, the feedback strip and
  `highlight()` with no CSS of its own.
  Bump the version whenever recipes or the style guide change.
- **Widget-failure loop, fixed.** A failed widget is reported to the tutor as
  a turn; it rebuilt, that failed, it was reported again. Three billed turns
  (about $0.59) before the page was left. Now one automatic failure report
  per learner action (`failureReportsRef` in `session-shell.tsx`). The
  failures themselves came from a page left open across hot reloads of
  `arrow-island.tsx`: every widget timed out at 4 s, the course's own figure
  too. A reload fixed it. Dev only, but reload before judging a widget.
- **Teach me this:** it said "Teach me this" even mid-lesson, and the tutor
  answered "we're already in Lesson 1". It now reads:
  - "Teach me this" before the tutor has spoken
  - "Keep going" once it is teaching that lesson
  - "Test me on this" when the lesson is done
- Checks: typecheck clean, 271 tests pass.
- Live spend on 10 Dec, seed session: about $1.74 in all, $0.59 of it the
  failure loop above. Turns more than 5 minutes apart miss the prompt cache
  and rewrite the whole prefix (~63k tokens, about $0.32 before output).

**8 Dec (later): lesson narration, and a copy rewrite.**

- **Narration is wired end to end** (README "Narration"): a Claude-written
  script, recorded by Chatterbox Multilingual V3 into the snapshot, played from
  the dock with the spoken block highlighted. English only for now; the user
  picked Chatterbox by ear in `experiments/tts/` and wants to start there.
- **Pace:** the user found the voice too fast even at 1x. It reads at about
  230 words a minute, and Chatterbox's settings barely move that. The renderer
  now lengthens pauses and stretches the audio to 0.9 (`PACE` in
  `lib/course/narration.ts`; README "Narration" has the variants tried). The
  user picked this by ear at localhost:8790/pace/.
- **Verified live:** `builder narrate … 1,10 --plain --force` published seed
  v1.1.5 at the new pace (lesson 1: 88 s of audio in 91 s; lesson 10: 113 s in
  143 s). In the browser on v1.1.4, these all work:
  - Listen, play and pause, and the `L` key
  - Seek, with the route answering byte ranges with a 206
  - Speed, remembered across lessons
  - Stop, which clears the mark
  - The highlight, with click-to-seek
  - Switching lessons, which stops the audio; un-narrated lessons show no control
- **Not done:** no lesson has a Claude-written script yet, only the plain
  reading. The billed run is waiting on the user's go-ahead.
- **Copy rewrite:** the user-facing text was rewritten across about 45 files,
  shorter and plainer. The landing hero is now "Drop in your docs. Get a course
  that teaches them." Prompts and the learner's own words sent to the tutor
  (starter buttons, "I'm stuck") were left alone.
- **Studio removed (8 Dec, the user's call: "create feels more natural").**
  The menu entry and the `/studio` routes are gone (404), along with
  `components/studio`, `lib/studio`, `app/api/studio`, `app/actions/studio.ts`
  and `studio.css`. They're in git at `10e69e0` if anything is wanted back.
  - **Kept:** `latestBuild` and `setPublished` live in `app/actions/owner.ts`.
    The owner publishes or unpublishes from the course page (`PublishToggle`).
    Every link that pointed at Studio now goes to Create, the build page or the
    course page.
  - **Lost:** deleting a course, editing sources or the curriculum, rebuilding
    an existing course, the review view, analytics and preview.
  - Verified in the browser as the learner (menu, the 404, no owner controls)
    and as the creator (unpublish, then publish, round trip).
  - Mentions of Studio further down this file are history.
- **Claude-written scripts:** lessons 1 and 10 published as v1.1.6 at the new
  pace (lesson 1: 438 words, 2m20s; lesson 10: 176 words, 58s). The user wants
  every narration written by Claude, never `--plain`.
- **Dev data:** session `cb7e56ae` re-pinned to v1.1.6 in SQL. The
  read-along was rechecked there after the stretch.

**8 Dec: Opus 5.5 for everything.** Every model default is now
`claude-opus-5-5`: planner, writer, review author and reviewer, figures, and
the tutor (via `COURSE_MODEL` in built snapshots, the seed course, the session
fallback, and the `sessions.model` default in migration `0003`). Opus 5.5 broke
two things, both fixed:

- **Forced tool calls return a 400.** The planner and writer now ask for the
  call, check that it happened, and remind the model once (`callTool` in
  `lib/course/builder.ts`). Their output limits went up (64K and 32K), because
  thinking is always on and counts against them. Verified: one live planner
  run, 21 s.
- **History must be append-only.** The tutor dropped each turn's state message
  and appended a fresh one, which on Opus 5.5 invalidates every later thinking
  block. State messages now stay in place (`replayHistory` in
  `lib/tutor/cache.ts`).
  - Verified live: two tutor turns with tool rounds on the dev session.
  - `scripts/thinking-binding-probe.ts` with enforcement on: the new replay is
    accepted, and the old replay is rejected with a 400.

Not done: the tutor runs at Opus 5.5's default effort (`medium`; Opus 5's
default was `high`). Notes the model writes between tool calls now arrive as
empty thinking blocks, so the learner sees fewer of those mid-turn lines.

**Dev data:** the active dev session `cb7e56ae` was switched to
`claude-opus-5-5` in SQL. Snapshots published before this change still name
`claude-opus-5`, so a new session on them starts on Opus 5 until the course is
rebuilt or the database reset.

**Before that, same day: the adversarial review.** After the lessons are written, and
before figures are drawn, a second agent reviews each lesson against its sources
and the author agent answers each finding. README "The adversarial review" has
the design; this is the state.

- **The loop** (`lib/course/course-review.ts`). Reviewer (`BUILDER_REVIEW_MODEL`,
  default `claude-opus-5-5`) raises findings with quotes. The author fixes the
  lesson or challenges with evidence. The reviewer rules on each challenge. The
  loop runs at most `REVIEW_MAX_EXCHANGES` (default 2) exchanges, with
  `REVIEW_CONCURRENCY` (default 3) lessons at a time. `BUILDER_REVIEW=0` skips
  it.
- **The host decides what counts, not either model:**
  - A finding whose quote is not in the lesson is discarded.
  - A challenge is upheld only with at least one quote the host verified in
    the lesson or the sources.
  - A fix closes only if the lesson actually changed that round.
  - A revision shorter than 40% of the lesson is refused.
  - After round 1, new findings must be about text that round changed. This
    makes the loop converge.
- **The audit trail** (`lib/course/review-log.ts`, `review-store.ts`). Every
  event is a row in `course_review_events`. Each row is hash-chained
  (`sha256(prevHash + canonical JSON)`, genesis 64 zeros). The closing event's
  hash is kept on `course_reviews.head_hash`, so a truncated trail is detected
  too. Migration `0002` adds a trigger that refuses any UPDATE on the events
  table.
- **Seen by humans only.** Studio's Review page showed each review (status,
  chain check, threads, diffs) and `/api/studio/...` exported it as JSON. Both
  went with Studio on 8 Dec; nothing shows reviews now.
- **One-off reviews:** `pnpm builder review <courseId> [1,4,7] [--sources
  <dir>]` reviews an existing course. It publishes the next patch version only
  if a lesson changed.
- **It does not block publishing.** Unresolved findings make the status
  `needs_attention`, and the course still publishes. Whether that should gate
  publish is an open decision.
- **The human feedback phase is not built.** The user wants it only after the
  initial review has closed. The event log already allows an actor `human`;
  the rule to enforce is "no human events before `closed`".

**Verified live** on seed lessons 1, 11 and 12, with sources from
`/mnt/c/Git/learn-signal-store`:

- **4 findings, all fixed**, over 3 rounds:
  - L1: the "know when not to" objective was not taught.
  - L1: in round 2, the reviewer caught a claim the author had added without
    support in the sources.
  - L11: id generation was unspecified, and types were missing.
- **One late finding** was discarded by the convergence rule.
- **Lesson 12 was clean.**
- **Outcome:** status `passed`, published as **v1.1.3**. Review
  `28eb4da5-ea48-4fcf-b6cd-73f90f2c76da` has 28 events.
- **In the browser:**
  - The chain verifies.
  - Threads and diffs render.
  - The export returns verification `ok`.
  - The learner gets 404 on the page and the export; signed out gets 401.
  - A forged `UPDATE` in psql was refused by the trigger.

**Not verified:**
- A full Studio build with the review inline (the live run used the CLI).
- A challenge upheld live. None occurred, so that path is covered by unit
  tests only.

**Tamper evidence, not tamper proofing.** Someone with database rights can drop
the trigger and rewrite the whole chain consistently. Anchoring `head_hash`
somewhere outside the database would close that gap.

**Same day: figures became plain diagrams.** The isometric "machine" figures
were dropped: the user wants a simple diagram you click to understand a
concept, not a device standing in for it.

- The brief is now `figure {concept, interaction}`.
- The figure agent is given a diagram skeleton, and the host injects the
  palette and widget classes (`lib/course/figure-base.ts`). The light page is
  the same page with `data-theme` flipped.
- The Anatomy skill is still mounted at `/skill`, as optional reference.
- **Live result:** the lesson-1 diagram took **3 rounds and 59 s** (against 52
  rounds, 13 min and about $3 for the machine). It was published as **v1.1.2**.
  The interaction was checked in both themes.
- The CLI is now `pnpm builder figure <courseId> <lessonId> [concept]
  [interaction] [--keep]`.

**Dev data:** the active dev session is pinned to **1.1.2** (the diagram
figure). **1.1.3** exists from the review run. `pnpm db:reset --yes` still
seeds 1.1.0.

**Before that, 8 Dec: figures built in advance.** Parts of a course are drawn at
build time, not by the live tutor. The first version used the Anatomy skill
(isometric, interactive SVG figures). The bullets below describe that version;
the diagram change above supersedes its brief and its look.

- **The skill is vendored whole** in `skills/anatomy/` (kit, examples, PDFs,
  shaders), pinned to upstream `1482e84`, MIT. `skills/README.md` says how to
  update it. The Docker runner stage copies it in.
- **The figure pass.** The planner may mark up to three lessons with a
  `figure {object, mechanism}` brief (`BUILDER_FIGURES`, default 3). After the
  write pass, `drawFigures` runs the figure agent (`lib/course/figures.ts`) on
  each, two at a time. It reads the full SKILL.md, writes a build script, runs
  it in a **workshop box** (`lib/sandbox/workshop.ts`: a fresh Boxlite box per
  command, skill mounted read-only at `/skill`, a temp dir at `/work`, no
  network), looks at a librsvg **preview** (`lib/course/figure-preview.ts`),
  and submits a dark and a light page. A figure that fails any check, or an
  agent that gives up or runs out of rounds, leaves the lesson without one.
- **One-off figures:** `pnpm builder figure <courseId> <lessonId> [object]
  [mechanism]` draws one into an existing course and publishes the next patch
  version. Point `FIGURE_IMAGE` at a local layout
  (`agent-tutor/grader-ngrx-signals:20` works) when the registry is unreachable.
- **Serving.** `/api/figure/<course>/<version>/<id>` returns the page with a
  `sandbox allow-scripts` CSP and no network; `FigureFrame` puts it in a
  `sandbox="allow-scripts"` iframe sized by a height message. Lesson view and
  Studio preview both draw them.

**Verified live:** the seed course's lesson 1 got a signal, computed and effect
figure in **52 rounds, about 13 minutes, about $3** (5.1M cache-read tokens),
published as **v1.1.1**. In the browser: it renders, it is interactive
(setting `a` updates the readout; `b.set(3)` leaves `result()` alone, as the
lesson says), storage and fetch are blocked inside the frame, it fits its
height with no scrollbar, the wheel scrolls the lesson, and it swaps pages
with the theme. Four fixes came out of looking at it: the height script went
before the **last** `</body>` (the kit inlines a template containing one, and
splicing at the first killed every figure's script); the frame border became
an outline; the page gets `overflow:hidden`; and the frame's own caption is
screen-reader only, because the page prints one.

**Dev data changed:** the active dev session
`cb7e56ae-6be1-4920-805b-f11c69b58448` was re-pinned from 1.1.0 to 1.1.1 in
SQL so `/learn` shows the figure. `pnpm db:reset --yes` still seeds 1.1.0, with
no figure.

**Not verified:** a full `buildCourse` where the planner marks lessons itself
(the live run used the CLI); the Studio preview with a figure in it (the dev
user does not own the seed course, so its preview 404s, correctly).

**Probes:** `scripts/figure-workshop-probe.ts` boots the workshop and builds a
skill example with no model, the cheap check after touching the box.
`scripts/figure-preview-probe.ts <page> <out.png> [region]` renders a page the
way the agent sees it.

**Before that, 8 Dec, in the browser: widgets.** The direction from here is a much
more visual, interactive tutor (see Next candidates). This round fixed what
stood in the way. Each fix below was verified live.

- **Widget markup ran in the real page.** A template's `on*=` handler or
  `javascript:` URL executed outside the VM. Patched in `@arrow-js/sandbox`; see
  README "The four things that are load-bearing", point 4.
- **Widgets landed on the wrong lesson.** They were stamped with the tutor's
  progress lesson, not the lesson on screen, so one written in reply to a
  lesson-11 submission was hidden. Every turn now carries `viewingLesson`
  (`TurnPlaceSchema`). The tutor's state message names it when it differs, and
  the emitWidget result records "over lesson N" so a reload restores it there.
- **Widget buttons were blank in the dark theme.** Every widget now starts from
  a themed base sheet with a class vocabulary (`lib/widgets/theme.ts`), injected
  as `main.css`. A widget that still paints with literal colours is mounted on
  the light palette instead.
- **The boot deadline never fired.** It now waits for `<arrow-sandbox>`'s
  `sandbox-ready`.
- **The emitWidget description was wrong in both directions.** A source audit
  of the sandbox found reactive attributes, timers, pointer and keyboard events
  all supported. It also found `console.log` dropped, non-bubbling events
  silent, `preventDefault()` throwing, and `output()` payloads truncated at
  three levels deep. The description now says so.

First widget written against the new description: an SVG step-through of
`patchState` with autoplay, using the base classes and reactive `class=`
bindings, and no literal colours.

Phase 0 complete, most of Phase 1, and the Phase 4 Course Builder. Before the
widget round, the last thing finished was **grading that actually grades**: exercise tests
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
2. **Grader images for new courses.** The builder writes graded exercises and
   proves them (`lib/course/exercises.ts`), but only when the course pins an
   image with its packages, which today means the seed course. A course new
   from Create gets ungraded exercises. It needs an image for its packages,
   picked from known ones or built from a generated
   `grader/images/<course>/package.json`: the design question is whether
   image builds happen per course or per stack.
3. **Course refresh.** `courseSources.contentHash` exists to detect changed
   sources; nothing uses it. Re-running a build when sources move is §8.3's
   one-click refresh and is mostly wiring over machinery that already works.
4. **Built-in visuals: figures, then more.** The direction from 8 Dec is that
   parts of a course are built in advance, visual and interactive, rather than
   left to the live tutor. This reverses the old "do not let the builder ship
   executable content" stance, on terms: a figure is model-written script, so
   it runs only in a sandboxed, network-less iframe at an opaque origin, never
   in the app's document (see README "Figures"). The figure pass is the first of
   these, now drawing plain clickable diagrams. Open questions: let the creator review or reject a figure
   before publish (today it ships with the build), give the workshop a
   Chromium image so the agent can run the skill's own `capture.mjs` and
   `lines.mjs` checks instead of the librsvg preview, and decide whether the
   builder should also ship course widgets on the same iframe terms.
5. **Human feedback on a closed review.** The next step the user named. A
   creator works through findings with the author agent, but only after the
   initial review has closed. Those turns go into the same chain as actor
   `human`. Decide first whether `needs_attention` blocks publishing.

6. **Repositories: steps 8 and 9, then writers that read the copy.** Record
   the commit in the snapshot and list changed cited files on a rebuild; have
   a maintainer of a real repository score a built course. Also check the
   reviewer's leniency: two repository lessons, one call each, no findings.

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

**A model on Ollama goes quiet while it writes a tool call.** Ollama sends no
bytes until the call is done, and Claude Code's stream watchdog cut those
requests after about 5 minutes and resent them. The explorer sets
`CLAUDE_STREAM_IDLE_TIMEOUT_MS` to 30 minutes on the Ollama path.

**The WSL copy runs what it was last given.** `up.sh` pulls the committed
`master`; uncommitted work on Windows reaches WSL with
`~/.agent-tutor-scripts/sync-src.sh`.

**The widget markup patch drops silently on an `@arrow-js/sandbox` upgrade.**
`patches/@arrow-js__sandbox@1.0.6.patch` is keyed to that exact version. Bump
the package and pnpm installs the unpatched renderer, and model-written `on*=`
handlers run in the page again. `tests/widget-markup-policy.test.ts` imports the
renderer from `node_modules` and fails when the patch is missing: re-port it
before upgrading, never delete the test to get green.

**The builder needs its own Boxlite home.** One Boxlite runtime per
`BOXLITE_HOME`, and the dev server's grader holds `~/.boxlite`. The builder
defaults to `~/.boxlite-builder` (top of `builder/index.ts`); a probe script
that boots boxes while the dev server runs needs the same, or it fails with
"Another BoxliteRuntime is already using directory".

**Figure workshop paths are guest paths, and the guest owns `/work`.** It can
leave a symlink there pointing anywhere on the host. Every host-side read and
write goes through `safePath` in `lib/course/figures.ts`, which resolves the
real path and refuses links; a new tool that touches `/work` must too.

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
  stops following. Navigating back to the tutor's current lesson rejoins it.
  That is deliberate.
- A widget the tutor wrote shows on a light card in the dark theme. It paints
  with literal colours (`#fff` and the like), so it is mounted on the light
  palette rather than left illegible. New widgets use the themed classes.
- A widget's `console.log` prints nothing. The sandbox drops it unless
  `debug` is set; this is the VM, not the bridge.
- A lesson has no figure though the planner suggested one. The figure agent
  may decline, run out of rounds, or fail; each logs one line in the build log
  and the lesson ships without. A figure added in a later version does not
  appear in a session pinned to an earlier one.
- A figure looks unchanged after editing `lib/course/figure-page.ts`. Figure
  pages are served `Cache-Control: private, max-age=86400`, so the browser
  keeps the old wrapper for a day. Add a query string or clear the cache; a
  learner never sees this, because a published figure never changes.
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

## 10 and 11 Dec: landing, audio, pictures, pages

- **Landing overhaul (10 Dec): "Your curiosity. Your course."** The user's
  direction, with a reference hero of die-cut stickers over square clouds.
  - Hero: pill, a Fraunces headline with a hand-drawn underline, one paragraph,
    a pill button, a proof line; on the right a field of stickers a visitor can
    drag (`components/marketing/sticker-field.tsx`, a toy: aria-hidden, nothing
    saved). Below: one manifesto paragraph with stickers in the line, How it
    works as three text blocks, four trust points, and the closing question
    with the goal box. The course cards and the illustration bento are gone.
  - Stickers (`components/marketing/stickers.tsx`): flat colour, thick ink
    outline, faces; the white paper is the same drawing again, every part
    white and 13 wide (`.stk-cut`), so the border follows any shape with no
    filter. Same colours in both themes. `PixelSky` draws the square clouds
    from seeded value noise, one path per shade.
  - How it works and sign-in use the same kit; `components/marketing/art.tsx`
    and its CSS are deleted. Fraunces 600 (upright and italic, latin and
    latin-ext, 79 KB, OFL) was downloaded with the user's OK into
    `public/fonts`, as `--serif`.

- **Audio on demand (11 Dec).** The user asked for audio to be optional at
  creation, recordable per chapter (and, they added, per lesson), running in the
  background with each chapter's status visible.
  - `build_jobs` gained `kind` (build | narrate), `narrate` (a build that queues
    audio after it publishes), `scope` (the lessons, their chapter, a label) and
    `progress` (per lesson: script, waiting, recording n/of, done, failed).
    Migration `0004_audio_jobs.sql`, applied in WSL. Every query for "the
    latest build" now filters `kind = 'build'`.
  - The worker never runs two jobs for one course at once (the claim skips a
    course with a running job): each job publishes a version numbered from the
    newest. `executeNarration` in `builder/index.ts`; the in-build pass and
    `BUILDER_NARRATION` are gone.
  - Audio patches publish with `keepListing`: before this, any publish listed
    the course in Explore, so recording audio for a draft would have published
    it (the `builder narrate` CLI had that bug too; fixed).
  - Status is derived, not stored: the MP3s in the current version plus the job
    rows (`lib/course/audio-jobs.ts`, pure and tested; `audio-status.ts` reads).
    Time left comes from the pace so far, shown only after a fair sample.
  - UI: the Create switch; the owner's Audio panel (course page and build page):
    a course bar, chapters with status chips, the running chapter's bar with
    percent and time left, lessons with Narrate, Retry, Cancel and a Listen
    button; a sidebar card while anything records ("Recording audio", course,
    chapter, lesson n of m, percent), "Audio saved" when the last ends; Updates
    folds a batch of audio jobs into one entry per course.
  - Learners mid-course get later audio: `fetchLesson` falls back to the current
    version's narration when its hash matches the pinned lesson's text.
  - Verified: 319 tests, typecheck, the claim guard in SQL, the worker's failure
    path for real (no voice available: progress and a plain reason), and
    server-rendered pages with staged jobs in every state (removed after).
    Not yet run: a real recording through the queue (Claude scripts are billed),
    and a visual pass in the browser (the extension was disconnected).
  - Later the same day: a real recording of lesson 23 through the queue
    (v1.2.2, listing unchanged). Then, at the user's request, a simpler Audio
    panel (one row per chapter: a dot per lesson, one action on the right) and
    Lessons | Audio tabs on the owner's course page (`?tab=audio`;
    `components/course/course-tabs.tsx`). Server-render verified only.

- **Pictures in sources, phase 1 (11 Dec).** Design and evidence in
  `docs/design/images-and-repositories.md`; the user's decisions (token never
  saved for private repos, Enterprise-licence notice, images before repos) are
  in its "Decisions" section.
  - **PDFs are a source now**, read with LiteParse 2.23.3 (Apache-2.0, PDFium,
    installed with the user's OK, ~60 MB) in `lib/course/pdf-source.ts`, OCR
    off. Embedded pictures come out with their page; a low-resolution one is
    cut from a 200 DPI render instead. Diagrams drawn as vector shapes are found
    by clustering the shapes (arrows join boxes; rules, logos, tables and boxed
    paragraphs are left out), cropped from the render, and their stray labels
    replaced in the text by one token. Scanned PDFs are refused for now.
  - Web pages keep their `<img>` (and `figcaption`), markdown keeps linked
    images, and a picture can be uploaded as a source of its own. Remote
    pictures go through the same SSRF guard (`guardedFetch`); SVG is skipped.
  - Pictures are normalised once (upright, 1600 px max, metadata stripped,
    WebP) and stored by hash in `uploads/<course>/images/`; the text carries
    `![alt](source-image:<hash> "page 12")` where each sat.
  - **Builder:** `lib/course/image-cards.ts` reads each picture with Claude
    Sonnet 5.5 (the user's call: half Opus's price; `BUILDER_VISION_MODEL`
    overrides) into a card (kind, keep or drop, labels, connections, printed
    values, transcript), then a second look at the picture alone, without the
    surrounding text, and only what both agree on stays. Labels are counted in
    the source's text; the long description is assembled from checked parts.
    Cached in `data/cache/image-cards/` by hash. Writers see the cards inline
    (`<figure id=...>` in the source) with `FIGURE_RULES`
    (`lib/course/lesson-figures.ts`); the review checks claims against the
    card; `attachImages` keeps only real ids. `BUILDER_IMAGES=0` turns it off.
  - **Lessons:** `:::figure <id>` + a caption line. The reader mounts the image
    (`components/player/source-picture.tsx`), numbers figures in reading order,
    adds the credit ("From X.pdf, page 2") and a Describe toggle. Snapshots
    hold `media/<hash>.webp`, served by `app/api/media/...` with the figures'
    access rule. The narrator and the tutor get each picture's description.
  - Create: uploads take PDFs (30 MB), pictures (8 MB) and text (2 MB); the
    server action body limit is 48 MB (it was Next's default 1 MB, so uploads
    over 1 MB had been failing silently before).
  - Verified: 334 tests, typecheck, the reader on a generated two-page PDF
    (diagram and chart both come out clean, labels gone from the text), the
    Create page renders.
  - **Paid test (11 Dec, user-approved):** a two-lesson build from that PDF,
    123 s, about **$0.66** (pictures read with Opus before the switch to
    Sonnet). Both cards correct, every connection and value confirmed by the
    second look. 3 placements over 2 lessons, captions as takeaways, prose
    pointing at printed labels with a question per picture. One slip: lesson 2
    asked the learner to "find the PSP in that picture", which the diagram
    does not show; the review missed it. Fixed by a rule for the writer
    (`FIGURE_RULES`: send the learner only to what the card lists) and the
    reviewer (check every sentence that points into a picture); a re-review
    of lesson 2 (about $0.16) caught and fixed it, quoting the card.
  - `builder review` now gives the reviewer the picture cards too (it read
    the raw tokens before), and publishes with `keepListing`, so reviewing a
    draft no longer lists it in Explore (the same bug narrate had).
  - The media route answers 200 webp signed in, 401 signed out, 404 for an
    unknown or malformed name. Test course `6496c033-...` (unlisted, v1.0.1)
    is left in the local DB. Seen in the browser later: figure, number,
    caption, credit and Describe all render.

- **Linked pages, pasted pictures, two fixes (11 Dec).**
  - Pasted text brings its pictures (`resolveImages`), like a markdown file.
  - Pages that pasted text or uploaded markdown link to are read one level
    deep (`pageLinks`, `readLinkedPages` in `lib/course/ingest.ts`): markdown
    links, autolinks and bare URLs; not pictures, files, code or anchors; at
    most 20, 4 at a time, none started after 90 s. Each becomes a source of
    its own, pictures and PDFs included. The Create button says "Reading your
    sources" while it waits.
  - What could not be read is now said: the Create action writes `note:`
    lines into the build job's log, and the builder keeps them on top. Before
    this, a file that failed beside one that worked vanished without a word.
  - URL fetches refuse a non-text content type on the headers, before
    downloading up to 30 MB of it.
  - Updates opened but was never seen: the sidebar scrolls, which clips the
    menu beside it. It is now fixed to the window (phone drawer unchanged),
    and the sidebar sits above the page so cards don't cover it. Checked in
    the browser.
  - A draft could not be read by its owner (the course page only said
    "Publish it to start learning"). The owner now gets "Read the draft"
    (the learn page already enrolled creators), or "Follow the build" while
    nothing is built yet. Checked in the browser.
  - Not done: reading lessons while the build is still writing them; a
    build publishes all lessons at once at the end.

- **Goal up to 5,000 characters, and a goal check by Haiku (11 Dec).** The
  user's requests: the goal is no longer the title; the same call validates
  the goal and suggests the title, level and pace.
  - `lib/course/goal-check.ts`: one call to `claude-haiku-5-5`, adaptive
    thinking, effort medium, its answer held by structured outputs to
    `GOAL_CHECK_SCHEMA` (usable, problem, title, level, pace; enums, no extra
    fields) and read again with zod (`readGoalCheck`, which makes the fields
    agree). Problems: gibberish, no_subject, not_learning; a refusal is
    "declined". Level and pace only when the goal says so ("unsaid" otherwise).
    The goal goes in as data in `<goal>` tags. `GOAL_CHECK_MODEL` overrides.
  - Create: Continue on step 1 runs the check ("Checking your goal"); a goal
    that is not usable stays there with a plain reason. A usable one fills the
    title (step 3, editable, "Suggest another"), and level and pace when said,
    marked "Suggested from your goal". The creator's own choices are never
    overwritten. A check that can't be made lets the creator on.
  - The server checks again on submit (the page's check is the browser's
    word), before anything is created. The build keeps the creator's title:
    the planner is told it, and the published metadata takes `courses.name`.
    Build instructions are capped at 8,000 characters (were 2,000).

- **Up to 20 web pages per course (11 Dec).** The user's request: one box
  per page, "Add another page" (Enter in a filled last box does the same),
  a remove button on each, and a check for the same page twice.
  - `lib/course/page-key.ts` (shared by page and server): http or https,
    "www.", a trailing slash, an #anchor and host case don't make another
    page; another path or query string does.
  - The page flags a repeat ("Already added above. It's read once.") and
    doesn't submit it; a malformed address is flagged too. The server dedupes
    again, also when two addresses redirect to one page, and notes repeats in
    the build log. Pages are read 4 at a time (`readPages`, which
    `readLinkedPages` became), none started after 120 s; each failure is
    reported on its own. Linked pages skip anything already read as a page.
  - Checked in the browser (three boxes, a repeat in another spelling
    flagged, "2 of up to 20"), then submitted twice with real pages, notes
    and a PDF (courses deleted after, no build run).

- **Code review of all of the above, and fixes (11 Dec).**
  - A malformed address made "Build this course" do nothing: the browser's
    own URL check blocked the submit over a box on a hidden step. The form
    is `noValidate` now; Build goes back to Sources and focuses the box.
  - A name cut from the goal (no title, goal check down) was kept for good.
    Now only a chosen name (typed, or suggested and kept) puts `CHOSEN_NAME`
    in the instructions, and the builder keeps `courses.name` only then.
  - The creator's own title is kept as typed (spaces tidied, 80 characters);
    `cleanTitle` is for the model's titles only.
  - Redirect repeats count against pages actually stored, so a page isn't
    lost when its twin fails; linked pages are deduped by `pageKey` and
    after redirects too.
  - One 150 s budget for reading typed and linked pages.
  - A picture whose fetch fails is counted (`unreached`) and noted in the
    build log ("pictures that couldn't be fetched: pasted notes (1)").
  - Goal checks are limited to 40 per creator per 10 minutes (in memory).
  - A title suggestion still on its way when the goal is re-checked no
    longer leaves the Suggest button spinning.
  - `readPages` returns skipped pages in input order (a test depended on it).
