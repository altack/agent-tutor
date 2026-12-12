# AgentTutor

AI-native learning platform. **Lessons are programs the agent writes, not
documents it retrieves.**

This is the implementation repo. The blueprint is
`../learn-signal-store/AGENT_TUTOR_PLATFORM.md`; the de-risking spikes and their
findings are in `../agent-tutor-spike/FINDINGS.md`. Where the two disagree, the
findings win — the corrections are folded into the code here and each one is
commented at the point it applies.

Current state: **Phase 0 complete**, plus most of Phase 1 and the Phase 4
builder (§18). A creator can give notes, web pages, PDFs, pictures or a git
repository and get a taught course out of it; a learner can browse, enrol,
read, navigate, and be tutored.

## Run it

```bash
cp .env.example .env          # set ANTHROPIC_API_KEY
pnpm install
pnpm db:push                  # sync the database to lib/db/schema.ts
pnpm seed:db                  # a demo learner, enrolled in whatever is published
pnpm dev
```

`db:push` diffs the live database against the schema and applies the
difference. **A schema change still needs `pnpm db:generate`**: the container
deployment builds its database from the files in `lib/db/migrations`, not from
the schema.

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

### Container image

```bash
podman build --target runner -t agent-tutor .     # or docker build
podman compose --profile builder up -d            # or docker compose
```

One image for every process: `node server.js` is the app, `node
dist/builder.js work` the builder, and `node dist/builder.js migrate` a
one-shot step that brings the database up to `lib/db/migrations` (Drizzle's
migrator) before either starts; `compose.yaml` runs them with Postgres and
Ollama. Data lives in named volumes (`pgdata`, `snapshots`, `uploads`,
`checkouts`, `ollama`), not in `./data`: Postgres, git and the snapshot writer
all chmod, which folders shared from a Windows or Mac host refuse. `compose
down` keeps them; `down -v` deletes them.

**Compose needs a Linux host with `/dev/kvm`**, which it passes to the app and
the builder for the sandbox. Podman and Docker Desktop on Windows run a
Hyper-V VM without it, so `up` stops there at the device. The image holds every production package rather than what Next traced,
because the builder loads the Claude Agent SDK and its native Claude Code
binary; git, for repository sources; both skills, the narration renderer and
the migrations. No `.env` goes in, and the build needs no database: the
database opens on the first query, not on import. Built with Podman 6.1.4 on
11 Dec: 1.4 GB, the SDK's binary runs (Claude Code 2.1.341), the server
starts and serves pages, the builder's loop starts. A real repository build
ran in these containers the same evening, Claude reading the copy, to a
published course in 394 s; that run had the sandbox off, on Windows.

### Starting over

```bash
pnpm db:reset --yes
```

Drops the schema and rebuilds it, clears `data/snapshots` and `data/uploads`,
deletes `.next`, and re-seeds.

The seed is `seed/`, in the repository: the rows (`seed/db.sql`), every
published version, and the courses' source files with the pictures they use.
`pnpm seed:save` writes it from the current database. It leaves out sign-in
tokens and everything learners did (sessions and chats, progress, enrolments,
submissions, finished checks, analytics, usage), and it refuses an account whose password is
not the dev one below. Without `seed/`, the reset falls back to the
hand-built course from `SEED_SOURCE_ROOT`. Either way the demo learner is then
enrolled in every published course. It refuses any cluster but 5433 unless you pass
`--force-port`, because both are usually up under the same database name and
deleting from the wrong one looks exactly like a delete that did not stick.

**`.next` is on that list for a reason.** `output: "standalone"` builds a
complete second app underneath it, with its own copy of `.env`, and
`SNAPSHOT_ROOT` is relative — so a server started in `.next/standalone` grows a
private snapshot tree there and reads whatever database its stale `.env` names.
That is how a course deleted from the database went on being served, and none
of it appears in a diff because `.next/` is gitignored. Both roots now refuse
to resolve inside a build output, which turns that into an error at startup
instead of a mystery.

There is no delete button: it went with Studio (8 Dec). To delete a course,
delete its `courses` row. The other rows cascade; the snapshot tree is removed by
the builder on its next start, or by `pnpm builder reap`, because the app mounts
that tree read-only and cannot unlink it; its uploads under `UPLOAD_ROOT` stay
until removed by hand.

Without Docker, point `DATABASE_URL` at any Postgres 17. Without `/dev/kvm`,
leave `SANDBOX_ENABLED=false`: everything works except code execution, which
fails loudly rather than pretending.

On WSL2 you also need `BOXLITE_SECCOMP=false` — kernel
`6.18.33.2-microsoft-standard-WSL2` rejects Boxlite's host-side seccomp filter
and kills the shim with SIGSYS before the VM enters. That toggle does not touch
the KVM boundary; it drops one layer of host-side defence in depth, so it stays
off by default and is opted into per environment, never in production.

To build a course from Create, the builder process must be running — the
app cannot write snapshots itself:

```bash
pnpm builder:work             # drains build_jobs, in its own process
```

A course from a repository can be tried without hosting the repository:
`scripts/repo-course.ts` makes one from a local checkout, as Create would
from an address, and prints the job to build. `REPO_EXPLORER=anthropic` maps
it with Claude instead of the local model; `BUILDER_MAX_LESSONS=1` builds only
the plan's first lesson:

```bash
pnpm exec tsx --env-file-if-exists=.env scripts/repo-course.ts <checkout> --goal "<the course goal>"
REPO_EXPLORER=anthropic BUILDER_MAX_LESSONS=1 pnpm builder run <jobId>
```

To grade exercises, build the course's grader image once (WSL/Linux, needs
`SANDBOX_ENABLED=true` for its self-test). It survives `db:reset`:

```bash
pnpm grader:image             # grader/images/ngrx-signals → data/images/
pnpm check:exercises          # every solution passes, every starter fails
```

```bash
pnpm test                     # about 450 unit tests, no database or network needed
                              # (tests/grader-harness.test.ts needs Linux)
pnpm typecheck
```

## Creating a course

`/create` → say what you want to learn (up to 5,000 characters; Claude Haiku
checks it can be built from, and suggests a title, and a level and pace when the
goal says) → add your sources → shape it (keep, change or re-suggest the title)
→ **Build**. Sources
come from pasted text, up to 40 web pages (each read once, however it's spelt;
a page can be a PDF), uploaded files (PDFs, pictures, text and code), or a git
repository (see "From a repository" below). Pages that pasted text or a markdown file links to are
read too, one level deep (up to 20), and anything that couldn't be read is
noted at the top of the build log. The figures in them come along: the builder reads each
picture, checks what it read, and lessons show the useful ones beside the
paragraph that uses them (see "Pictures from the sources" below). The owner
publishes or unpublishes a course from its own page; there is no separate
creator workspace (Studio was removed on 8 Dec).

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

### Pictures from the sources

PDFs are read locally with LiteParse (no OCR, no network); embedded pictures
and diagrams drawn as vector shapes both come out as images, the latter
cropped from a page render. Web pages keep their images, markdown its linked
images. Each picture is stored once by its hash and leaves a token in the text
where it sat.

Before planning, the builder looks at every picture (`lib/course/image-cards.ts`):
what kind it is, whether it teaches anything, the words printed on it, the
connections drawn and the values printed. A second look at the picture alone
keeps only what both looks agree on, because vision models misread arrows and
values far more than labels. Writers place kept pictures with
`:::figure <id>` and a one-line caption, point at them in the prose using the
words printed on them, and ask the learner to do one thing with each. The
reader numbers them, credits the source and page, and offers the checked
description as text. Design and evidence: `docs/design/images-and-repositories.md`.

Not read yet: scanned PDFs (no OCR), Word and PowerPoint (they need
LibreOffice).

### From a repository

The creator gives an https address (GitHub, Azure DevOps, Bitbucket or any
other host) and, for a private repository, a token in a box of its own. Create
checks the address as it is typed and asks the host whether the repository is
there. The course is shaped by the creator's goal, not by a fixed
"onboarding" template: a repository of documents gets a course on what the
documents say. Plan and evidence: `docs/plans/repositories.md`.

- **The copy** (`lib/course/repo/git.ts`, `copy.ts`) is a plain shallow clone
  (50 commits, 3 minutes, 500 MB, 50,000 files) made after Create has
  answered, into `CHECKOUT_ROOT`, one folder per build job, deleted when the
  build ends. Nothing in the repository runs: no hooks, submodules or LFS.
- **The token is never saved.** It lives in the memory of the one call that
  clones, and reaches git as an HTTP header through `GIT_CONFIG_*` variables:
  never in the database, the job, a URL, argv, `.git/config` or a log. Create
  notes that analysing a private repository is expected to happen under a
  Claude Enterprise licence, and that it is the creator's call.
- **Secrets stay out** (`secrets.ts`): files that exist to hold them (`.env`,
  keys, certificates, credential stores) are never opened, and secret-looking
  values elsewhere become `[redacted]` in everything a model sees.
- **The survey** (`survey.ts`, no model): layout, docs, manifests, tests, CI
  and recent history, so the model spends its time reading code rather than
  finding it.
- **The explorer** (`explorer.ts`) is an agent on the Claude Agent SDK with
  one skill, `skills/map-repository/SKILL.md`, and only our read-only tools
  over the copy (`tools.ts`: list, read, search, a file's history, a commit).
  No shell, no network, an empty home folder of its own, no database settings
  in its environment. It answers with the fact sheet as structured output;
  every fact carries a quote from a file line or a commit, and `dossier.ts`
  drops any whose quote isn't there. What the repository doesn't say comes
  back as questions for a maintainer, never as guesses.
- **Who reads it:** `REPO_EXPLORER=ollama` (the default) runs `REPO_MODEL`,
  Qwen 3.5 9B, through `OLLAMA_URL`; it is downloaded on first start, with
  progress in Create. `REPO_EXPLORER=anthropic` uses Sonnet 5.5 at high
  effort. On this repository Sonnet mapped 100 to 114 checked facts (0 or 1
  dropped) in 2 to 3 minutes for $0.35 to $0.58. A 4 GB laptop GPU runs the
  9B model at about 2.5 tokens a second: fine for checking the wiring, too slow
  for a whole map.
- **Then it is a source like any other.** The fact sheet (`fact-sheet.ts`)
  goes to the planner and writers (Opus 5.5), and the adversarial review can
  read the copy itself (see "The adversarial review").

### What a lesson is made of

Lessons are written in a small markdown dialect the reading pane draws
(`lib/markdown/lesson-markdown.ts`), one top-level element per block, so
narration and slides count blocks the same way:

- callouts: `> [!TIP]`, `> [!NOTE]`, `> [!IMPORTANT]` (drawn as "Key idea"),
  `> [!WARNING]` ("Watch out"), `> [!CAUTION]`, with an optional title after
  the marker;
- `:::cards`, `:::steps`, `:::tabs` and `:::recap`, each closed by a `:::` line;
- `:::widget <id>`, where one of the lesson's own widgets sits.

The voice is a mentor's, written down once in `lib/course/lesson-style.ts` and
quoted by the lesson writer, the checkpoint writer and (in its own words) the
tutor's platform prompt: a hook first, three to six `##` sections (each one a
slide), short paragraphs, mistakes named kindly, a recap last.

How a lesson teaches follows what learning research has found to work (the
sources are in the file's comment): one main idea and at most five new terms
per lesson, each explained where it first appears (cognitive load); a
concrete case or worked example before the rule; no rhetorical questions,
but a prediction at the end of a section answered on the next screen
(pretesting); the earlier idea recalled at the start (spacing). The plan's
approach (`code-first`, `theory-first`, `socratic`) is spelled out for the
writer and the tutor; Socratic questioning happens in the chat, where the
learner can answer.

After the adversarial review, three more passes run on the reviewed text:

- **Checks.** Lessons the planner marked get an interactive widget written
  against the tutor's own recipes, checked by `lib/widgets/validate.ts` (the
  same rules the recipe tests hold), repaired once, else left out, and placed
  at the end of the section that taught it. `BUILDER_WIDGETS` caps them (16;
  `0` turns the pass off). They cost nothing to show, and their answers stay
  on the page until the learner presses **Talk it over with your tutor**,
  which sends them as a list in the learner's own voice
  (`lib/course/shared-answers.ts`); the tutor answers in the chat, starting
  with what was right. A check that fails to boot gets one quiet retry and
  never costs a tutor turn: the tutor cannot repair course content.
- **Checkpoints.** Four to six multiple-choice questions per phase
  (`lib/course/quiz.ts`), shown under the phase's last lesson, one at a time,
  with the why after each answer. Practice: nothing is recorded, and the
  misses go to the tutor only if the learner asks.
- **Graded exercises.** When the course's runtime pins a grader image and the
  packages it bakes, exercises are written with `solution.ts` and
  `solution.test.ts` and proved in that image exactly as
  `pnpm check:exercises` does: the solution passes, the starter does not. One
  repair with the grader's own output; an exercise that still fails is
  dropped. A rebuild carries the runtime over from the course's current
  snapshot (`builder run <jobId> --sources <dir>` reads sources from another
  root, as the seed course's are).

The build log ends with what the plan, lesson, check, checkpoint and repair
calls cost; the review and figures report their own. A trial over two seed
sources (one phase, two lessons, every pass, no review) cost **$0.70**, and
both of its exercises proved on the first try.

**The seed course was rebuilt this way on 10 Dec** (v1.2.0, job `1cedc9f0…`),
from its 23 sources, replacing the hand-made 35-lesson version for new
sessions. In 19 minutes: 8 phases and 24 lessons, each with four to six
sections, callouts and cards and a recap; the review raised 29 findings and
the author fixed all 29; 16 checks placed (two of them repaired once, for
`computed()` and `fetch`); a six-question checkpoint per phase; 9 graded
exercises, 8 proved first time and 1 repaired (it imported type-only exports
as values, which Node's type stripping keeps), none dropped; 3 figures. Cost
about **$10.95**: $5.37 plan, lessons, checks, checkpoints and repair, $4.60
review, $0.98 figures. `pnpm check:exercises` proves all 9 again
independently. The planner named the tutor Mira, "a friendly Angular
developer" who treats a wrong guess as a useful clue.

`/dev/lesson` (development only) renders lessons without a session: a sample
with every block, a trial build saved to `data/dev-lesson.json`, or a published
course with `?course=<id>[&v=<version>]`.

### Figures

A third pass draws the few lessons whose idea is clearer seen and clicked than
read: a data flow, an order of operations, a state machine, a dependency graph.
The planner marks them (what the diagram shows and what the learner does to it,
at most three per course), and after the lessons are written a figure agent
draws each one as an **interactive diagram**: the concept's own parts as boxes,
nodes, arrows and states, named as the lesson names them, which the learner
clicks or steps through while a line underneath explains the current state.
Built in advance, like everything else a learner reads; the tutor never draws
one live.

**The concept, not a metaphor for it.** The first version drew each idea as a
detailed isometric machine with the Anatomy skill (vendored under
`skills/anatomy`, `skills/README.md` has the commit): a pin-tumbler lock for a
cache key. A picture the learner has to decode before reaching the concept is
one more thing to learn, and it cost 50-odd agent rounds and about $3 a figure.
A plain diagram of the real parts teaches more for a fraction of that (3 rounds
and a minute for the seed course's lesson 1). The skill stays mounted as
optional reference; the prompt no longer carries it.

**The page is given its look.** `lib/course/figure-base.ts` adds the app's
palette, both themes, and the class vocabulary the tutor's live widgets use
(`.node`, `.edge`, `.card`, buttons, motion) to the page the agent writes, so
diagrams look like the product. The light page is the same page with the other
theme, which only works because colours come from variables: submit refuses a
literal colour, a script that does not parse, a page with no diagram or nothing
that responds to the learner, and any network reference.

The agent writes one HTML page and checks it by looking: it has no browser, so
`lib/course/figure-preview.ts` renders the diagram's SVG at rest, in either
theme, to PNG with librsvg; it previews a clicked state by writing a copy with
that state in the markup. Anything it runs goes to a **workshop box**
(`lib/sandbox/workshop.ts`): no network, a fresh box per command. It may
decline when a diagram would not teach more than the prose; a lesson without a
figure is an ordinary lesson.

The page is model-written script, so it never enters the app's document. It is
served by `app/api/figure/...` with a `sandbox allow-scripts` CSP and
`default-src 'none'`: an opaque origin with no network, even opened directly.

To add or redraw a lesson's diagram without rebuilding the course:
`pnpm builder figure <courseId> <lessonId> [concept] [interaction] [--keep]`. It
replaces the lesson's figures (`--keep` adds instead) and publishes a new patch
version; sessions keep the version they opened with.

### Narration

A lesson can carry a **recorded voice-over**: a teacher talking the learner
through the page, in English, with the block being spoken highlighted as it
goes. It is recorded at build time like everything else a learner reads, never
synthesised live, so playing it costs nothing and sounds the same every time.

**The voice** is Chatterbox Multilingual V3 (Resemble AI, MIT), picked by
listening against Kokoro, OmniVoice, Dia and CosyVoice3; the benchmark and its
report are in `experiments/tts/`. It is the model's own built-in voice, not a
clone of anyone. Every file carries Resemble's inaudible Perth watermark.

**The script** is written by Claude (`lib/course/narration.ts`): the spoken
lesson, not the page read aloud. Code is talked about, never spelled out. Each
segment names the lesson block it covers (`lessonBlocks`, marked's top-level
tokens) and a tone (calm, warm, bright) that sets the voice's expressiveness.
The budget is about 0.6 words per word of prose plus 35 per code block, 120 to
700. `--plain` skips the model call and reads the page as written: free, for
testing the recording pipeline, not what a learner should hear. A lesson whose
script fails gets no narration rather than a plain reading.

**The recording** runs `narration/render.py` in its own Python environment,
one MP3 per lesson plus the start and end of every segment. It lands in the
snapshot as `narration/<lessonId>.mp3`, with the lesson's JSON holding the
segment timings and a hash of the lesson body. A lesson whose body changed
since it was narrated loses its narration on the next publish rather than
playing the wrong words.

**The pace is set after recording.** The built-in voice reads at about 230
words a minute, quick for a lesson, and the model's own settings barely move
it (228 to 236 across `cfg_weight` and `exaggeration`). So the renderer
lengthens the pauses the voice already leaves (sentence breaks by 0.3 s, commas
by 0.1 s) and stretches each piece to 0.9 of its speed without changing pitch
(WSOLA, in numpy). That gives about 200 words a minute, chosen by ear from seven
variants. The knobs are `PACE` in `lib/course/narration.ts`. Rendering each
sentence on its own with silence between was tried and dropped: recording took
four times as long. So was giving the model a slowed sample of its own voice to
copy, which recorded three times slower in the one test run.

**In the player**, a narrated lesson shows **Listen** in the dock. Playing it
gives play/pause, a scrubber, speed (1, 1.25, 1.5, 0.75; remembered) and stop.
The current block is marked, the pane follows it unless the reader has touched
the page in the last six seconds, and clicking a block jumps the voice there.
`L` plays or pauses. The audio comes from `app/api/narration/...`, behind the
same access rule as the lesson, with byte ranges so seeking does not download
the whole file.

**Slides.** The dock's slides button shows a lesson one `##` section at a time
(remembered per browser as `agent-tutor:lesson-mode`): a bar on top with the
section's title and dots, Back and Next (named after the next section) at the
bottom, arrow keys and a swipe to turn. Narration turns the slide when the
voice reaches a block on the next one. The hero and figures sit on the first
slide; the exercise, the checkpoint and "up next" on the last.

Setup, once per builder machine:

```bash
bash narration/setup.sh          # Python 3.11 venv, pinned Chatterbox; prints NARRATION_PYTHON
```

Creators record it from the app: a switch in Create ("Narrate the lessons")
queues one narrate job per chapter once the build publishes, and the owner's
Audio panel on the course page (and the build page) records a chapter, one
lesson, or every chapter still without a voice. Each is a row in `build_jobs`
with `kind = 'narrate'`, taken by `builder work` like a build, one at a time per
course; progress is written to the row's `progress` column about once a second
and drawn by the panel and by a "Recording audio" card in the sidebar. Every job
that records something publishes a patch version without touching the course's
listing, and learners mid-course hear it: the player takes audio from the
current version when the text matches the version they are pinned to.

From a shell, without the queue:
`pnpm builder narrate <courseId> [lessonIds] [--plain] [--force]`. It picks
lessons without a current narration (`--force` redoes them) and publishes a new
patch version.

**Costs, measured** on a 4 GB laptop RTX A2000: the voice loads in 14 s and
uses about 3.4 GB of GPU memory; recording takes **1 to 2 times the audio's
length** (88 s of audio in 91 s, 113 s in 143 s; slower runs before the pace
change took 124 s for 76 s). On CPU it is about 6 times.
A 35-lesson course is roughly an hour of GPU time. The files are about 64 kbps,
600 to 800 KB per lesson. Run nothing else on a small GPU at the same time:
on Windows an overcommitted GPU spills into shared memory and stalls without
an error.

### The adversarial review

Every build now has a second agent attack the course before it is published.
After the lessons are written and before the figures are drawn, a **reviewer**
(`BUILDER_REVIEW_MODEL`, Opus 5.5 by default) reads each lesson against the
sources it was written from and reports what a learner would come away
believing that is false or broken: claims the sources contradict or do not
support, code that would not run, objectives not taught, exercises the lesson
does not equip a learner for, and places a learner would lose the thread (a
term used before it is explained, too much at once). The **author** (the lesson writer's model) answers
every finding: *fix* it, or *challenge* it and keep the text, with verbatim
quotes from the sources or the lesson as proof. A fix may also narrow the
lesson's objectives, when the sources can't teach one as written. The reviewer
rules on each answer, and that repeats (`REVIEW_MAX_EXCHANGES`, default 2)
until nothing is open. A finding the last ruling raised, about text a fix had
just written, gets one more turn of its own, so a late fix can't leave a lesson
worse with no answer. Whatever is still open after that is marked unresolved,
for a human.

**The host checks the proof, not the agents.** Every quote is looked up in the
text it claims to come from (`lib/course/course-review.ts`), and:

- a finding whose quote is not in the lesson is discarded;
- a challenge is upheld only with at least one quote the host found, whatever
  the reviewer says;
- a fix is closed only if the lesson really changed that round;
- a revision that cuts the lesson to under 40% of its length is refused;
- after the first round, a new finding must be about text that round changed,
  so the loop converges instead of moving the goalposts.

**From a repository, both sides can read the code.** A course from a
repository is written from its fact sheet, the explorer's checked facts. In
its review the reviewer and the author can also read the copy, through the
explorer's read-only tools (`REVIEW_REPO_READS` calls per answer, default
20), and cite a file as `repo:<path>`: the host looks the quote up in that
file, secrets redacted.

**Official docs for a gap, when the creator allows it.** "Fill gaps from
official docs" in Create lets the author search the web and read pages
(`REVIEW_WEB_PAGES` per lesson, default 3; `REVIEW_WEB_SEARCHES` per answer,
default 3), only when a finding says the sources don't cover something the
lesson needs or teach an objective. The host fetches each page from a public
address, as for the creator's own pages, pictures left out; the page becomes
a source of that lesson, cited by its address, and every quote from it is
looked up in the page as read. The reviewer sees the pages apart and treats
any that isn't official documentation as unsupported. They show in the
course's source list with a globe; a rebuild doesn't plan from them, and the
review reads the web again if it is allowed. Search runs on Anthropic's web
search tool, billed per search on top of tokens.

**Auditable, and for humans only.** Every step is an event in
`course_review_events`: findings, answers with each quote marked found or not,
rulings, full before-and-after text of every revision, every decision the host
made on its own, and token usage per role. Events are hash-chained
(`lib/course/review-log.ts`): each hash covers the previous one, so a changed,
removed or reordered entry breaks the chain from that point, and the review row
keeps the closing hash so a trail cut short shows too. A trigger refuses
updates to the table. Nothing in the app shows the review since Studio was
removed (8 Dec); the record stays in the database with its chain, and
`lib/course/review-view.ts` still turns it into the owner's view for whatever
shows it next. Learners never see it and the tutor never reads it; they get the
lessons it settled on.

The review does not block publishing yet: a course with unresolved findings
still publishes, with the review row marked `needs_attention`. To review a course that
was built before reviews existed, or to look again:
`pnpm builder review <courseId> [1,4,7] [--sources <dir>] [--web]`. It
publishes a new patch version only if the author fixed something; `--web`
allows official docs as above. The build page's review line counts each lesson
from its latest review, so lessons reviewed again this way stop showing as
unresolved once they are settled. `BUILDER_REVIEW=0` turns the pass off for
builds.

### When a course changes

Learners follow a course to its newest version (`lib/course/changes.ts`,
`lib/course/updates.ts`). Every publish records what changed against the
version learners were served, in `course_snapshots.changes`: lessons added,
removed and changed, and a map saying which old lessons each new one came
from. An update (a review fix, a figure, audio) keeps its lessons and is
matched by title; a rebuild may re-plan the course, so the model maps the
lessons and writes a sentence on what is new (title matching if that call
fails).

Nothing moves during a visit: a session stays on its version. When the
learner next opens the course and it has a newer version, the old session
ends, their progress and finished checks are carried through the maps, and a
session opens on the newest version with the conversation copied into it, so
the learner sees it and the tutor remembers it. The copy leaves out thinking
blocks: each is bound to the system prompt it was written under, which the
new version changes, and dropping them from the front of a conversation is
allowed. A lesson counts as done only if every lesson it came from was
done and it teaches nothing new; when unsure, it is not done. A dialog shows
the changes once (versions that changed nothing visible, such as audio, are
left out), the home page marks the course "New version" until then, and a tab
still open on the old version is told to reload. Progress records the version
its lesson ids belong to (`progress.version`).

For versions published before this, `pnpm builder changes <courseId>` records
their changes, each against the version before it.

## Lesson checks

A lesson's own checks (the course's widgets and the phase checkpoint) are
kept once finished, in `lesson_checks` (`lib/course/checks.ts`): the answers
and the check's result, such as `{ score, total }`. A widget runs in a sandbox
and starts blank on every load, so a check finished on an earlier visit is
drawn closed, with its score, "Talk it over with your tutor" (until it has
been) and "Try again". The checkpoint opens on its result. Nothing is sent
to the tutor unless the learner shares it. Checks move to a newer version
with their lesson (`carryChecks`: the lesson became exactly one lesson that
teaches nothing new); others start over.

## Doing an exercise

A lesson with an exercise gets an editor in the reading pane. Run sends the code
and gets back a per-test table under it, while the tutor talks about the failures
in the dock.

**Submissions go through the tutor, not around it.** Run posts an
`exercise_submit` turn; the tutor calls `evaluateExercise`; the grader's verdict
comes back on the same stream as an `exercise_result` event, which the pane
draws and the tutor reads. A private grading endpoint would have been less code
and is the wrong shape: the tutor would be able to say a submission passed while
the panel said otherwise, or — worse — never hear about the attempt at all and
carry on teaching past a learner who is stuck. The layer-1 prompt says a
submission must be graded by running it, because a model asked to look at code
will happily give an opinion instead.

**Monaco is bundled, not loaded.** `/learn` ships `script-src 'self'` and
`connect-src 'self'`, and the usual integration fetches the AMD loader from a
CDN, which that header refuses. `lib/client/monaco.ts` imports the pieces it
wants from the npm package and hands Monaco a same-origin worker. It imports
`editor.api` plus eleven named contributions rather than the package root,
because the root pulls in 84 language definitions and four language services
whose workers we do not ship.

**No TypeScript language service, on purpose.** Exercise code imports packages
that do not exist in the browser. A language service would underline every one
of those imports in red and be wrong about it, which is worse than no
diagnostics — the learner cannot tell our noise from their bug. Syntax colour
comes from the Monarch tokenizer; correctness comes from the sandbox, which has
the real dependencies.

Every attempt is written to `exercise_submissions`, failures included: the table
is the only record of how a learner got to a passing answer, and `durationMs` on
each row is one more sample of the harness question above.

### What grades it

**The snapshot carries the tests; the image carries the runtime.** An
exercise's `testCode` is a `node:test` file, written into the grader box as
`solution.test.ts` beside the learner's `solution.ts`. The course pins an image
*name* (`runtime.harnessImage`), and the image bakes Node, the course's
packages at exact versions, and the harness under `/opt/agenttutor`. Tests are
versioned with the course and frozen with it; packages are a runtime concern and
do not belong in every snapshot. The model supplies neither, so the tutor still
cannot swap in tests of its own.

**The harness is `node --test` with a reporter of ours**, not Vitest: the
measurement below is the whole reason. `grader/harness/reporter.mjs` turns the
run into the `AGENTTUTOR_RESULT:` line `classify()` parses, with each failure's
assertion message, and lifts a file that cannot load (a syntax error, a bad
import) into a row carrying the source line and the error rather than "crashed".

**A learner cannot forge a pass.** The reporter runs in the test runner's parent
process; the learner's code runs in the child, whose stdout is a pipe to the
reporter, not the box's stdout. Learner output is shown indented, so no line of
it can start with the marker, and `classify()` reads the last marker anyway.
`process.exit(0)` at import, which `node:test` itself counts as a passing file,
comes back as a failing row and a `failed` outcome. `tests/grader-harness.test.ts`
runs each of those cases for real.

**Images are built without Docker.** `pnpm grader:image` fetches the base image
from its registry, installs the packages on the host, and writes base + one
layer as a standard OCI layout under `data/images/`. Boxlite boots it directly
(`rootfsPath`), and `lib/sandbox/images.ts` prefers a local layout to the
registry for the same name. The build is reproducible: the same inputs give the
same digest. Then it boots the result and grades its own self-test through the
real port. `skopeo copy oci:<dir> docker://…` publishes the layout unchanged
when a deployment needs a registry.

**The NgRx image needs Angular's JIT compiler preloaded.** `signalStore()`
returns an injectable class in Angular's partial-compilation format, which
nothing has linked outside an Angular build; `setup.mjs` loads
`@angular/compiler` so Angular links it at runtime.

Measured through the port on the NgRx image (one warm box, 1 CPU):

| what | time |
|---|---:|
| first grade of a session (boot + run) | 1.5–2.2 s |
| a warm grade, 6 tests | 510–540 ms |

That is about 3× the 154 ms the harness measurement below got for four bare
tests. The difference is loading Angular, twice: `--import` preloads the
compiler in the runner's parent as well as in the child that runs the tests.
Preloading in the child only measured ~70 ms faster, but needs Node's internal
`NODE_TEST_CONTEXT` variable, so it is not done.

`runCode` no longer goes through `npx tsx`. It runs the image's
`/opt/agenttutor/run`, or plain `node` on an image without one. Node strips the
types itself.

## Layout

```
app/
  (marketing)/          landing, /courses marketplace + detail, /how-it-works
  (app)/                /dashboard learner home, /goal, /build/[id], /learn/[id],
                        /settings
  api/session/[id]/turn the one streaming endpoint
  dev/widgets/          the widget recipes, mounted (404 in production)
  actions/              Server Actions — everything that is not the stream
  globals.css           design tokens: colour, type, spacing, shape, motion
  styles/               chrome, learner, player layers
components/
  arrow-island.tsx      the React / Arrow bridge
  code-editor.tsx       Monaco, self-hosted (see lib/client/monaco.ts)
  exercise-panel.tsx    write, run, read the per-test results
  session-shell.tsx     the one client island: rail + reader + tutor dock
  chrome/  learner/  ui/
lib/
  tutor/                the agent loop, prompt layering, tools, cache telemetry
  sandbox/              three ports (grader, builder, figure workshop), one
                        Boxlite adapter
  course/               snapshot manager, publish, builder, figure agent, review,
                        build-log parser, types; pdf-source and image-cards for
                        pictures in sources
  course/repo/          repositories: address, clone, secrets, survey, tools,
                        the explorer and its fact sheet
  brand/cover.ts        deterministic cover artwork
  discovery/            marketplace search and browse queries
  db/                   Drizzle schema + migrations
  exercises/            submission reads and writes
  auth/  progress/  analytics/  notifications/  client/
builder/index.ts        separate process — the ONLY snapshot writer
skills/anatomy/         the Anatomy skill, vendored; optional reference for the figure agent
skills/map-repository/  the explorer's skill: how to map a repository into cited facts
narration/              the Chatterbox narration renderer (Python, run by the builder)
grader/
  harness/              grade, run, reporter.mjs → /opt/agenttutor in every image
  images/ngrx-signals/  the NgRx course's packages, preloads and self-test
scripts/build-grader-image.ts
                        pnpm grader:image — an OCI layout, no Docker
scripts/check-exercises.ts
                        pnpm check:exercises — solutions pass, starters fail
scripts/measure-harness.ts
                        how much of a graded submission is the harness
scripts/seed-course.ts  the hand-built NgRx course. Not part of setup: it
                        needs ../learn-signal-store, which is not in this repo.
                        Run it directly with tsx when those sources are present.
scripts/seed-exercises/ its exercise tests and reference solutions
scripts/repo-course.ts  a course from a local git checkout, for trying repositories
```

## The interface

Two registers over one set of tokens. Learner surfaces are editorial: lesson
bodies set in a serif at a real reading measure, generous whitespace, artwork
that carries the subject.

Three things are worth knowing before changing any of it:

**Widgets are the agent's medium, not the course's.** The thesis at the top of
this file is the whole point: the tutor writes UI for the learner in front of
it, about the thing they are stuck on, and `emitWidget` is how. Ask it to show
you how `linkedSignal` survives a source change and it builds a three-way
comparison you can drive — that is a lesson no snapshot could have shipped,
because it did not exist until you asked.

A course also carries widgets of its own: since 10 Dec the builder writes a
short check into most concept lessons (see "What a lesson is made of"). Those
are practice, the same for every learner and free to show; the tutor's are
about the learner in front of it. Both kinds mount through `ArrowIsland`
against the same base sheet and pull the same context slice via
`lib/course/widget-context.ts`, so the same widget cannot see different values
depending on how it reached the page.

Getting the tutor to actually use it took rebalancing what it reads. The tool
description led with three lines of invitation and twenty-four of "idiomatic
Arrow will fail here", and rule 2 told it to lead with a code example — which a
markdown block satisfies. Across every session in the database it had emitted
zero widgets. The constraints are all real and all still there; they just no
longer arrive before the reason to reach for the tool at all.

**A widget can ask, not just show.** `output({type:'answer', data:{prompt,
answer}})` arrives as a turn attributed to the learner — a real answer the tutor
marks and follows up on, distinct from the `widget_interaction` telemetry that
is explicitly *not* the learner speaking. That distinction is the whole reason
answering inside a widget was impossible before: everything a widget sent
arrived labelled "not typed by the learner", which is the wrong thing to say
about someone's answer to a question. Provenance is kept anyway — the transcript
names the widget the answer came through and tells the tutor to treat the
payload as data.

Three things follow from having the channel:

- `interact` no longer produces a turn and no longer vanishes. The last one is
  handed to the tutor as context alongside the next answer, so it sees how the
  learner got there without paying a turn per slider drag.
- An answer given while the tutor is mid-sentence is **queued**, not dropped.
  It used to be discarded on the spot with no feedback.
- A widget that fails to boot now tells the tutor so. It wrote the code; it is
  the only thing that can fix it, and it used to be told nothing at all.

`emitWidget` also takes a `slot`. `exercise` mounts the widget inside the
exercise panel under the instructions, which is where a check on the exercise
belongs — the learner answers beside the editor instead of in the chat.

**The tutor can point at the lesson.** `showPassage({lessonId, quote?, reason?})`
takes a quote of 3 to 15 words, which must appear in the lesson body. Markup
and typography are ignored on both sides (`lib/course/passage.ts`), and a quote
the lesson does not contain is refused, so the tutor cannot point at text it
made up. For the lesson on screen, the pane scrolls to the block (or the list
item) holding the quote and lights it for a moment. For any other lesson
nothing moves: the message carries a "Go to lesson N" card, and pressing it is
the learner's yes. The card stays in the chat, so "Show me" brings a passage
back later. `tests/passage.test.ts` covers the matcher and all three outcomes.

**The model does not write Arrow from memory, or style from scratch.**
`readReference({what:"widget_recipes"})` returns six worked shapes, kept out of
the cached prefix and pulled on demand:

- a multiple-choice check
- a before/after comparison
- a stepper with Play
- a live demo
- rounds of sorting cases into kinds
- an SVG diagram driven hop by hop

The tutor copies what it is shown, so the recipes are its taste as much as its
syntax. The first four used private class names with no CSS behind them, and
widgets written from them came out as bare buttons with no visible selected
state. Every recipe now composes the themed classes in `lib/widgets/theme.ts`
and ships no CSS of its own. Those classes cover:

- a prompt card, answer options (rows, or tiles with a hint) with correct and
  wrong states, and a feedback strip that carries the next action
- a quiz HUD, buckets, bars and timelines
- six category hues, switches and tabs
- code tokens, coloured by the host (below)
- SVG nodes, edges and ripples, and motion

The style guide also sets a text budget: one-sentence prompts, labels of one to
three words, never a paragraph.

**Code is coloured the same everywhere.** `lib/code/highlight.ts` is a small
regex scanner, no dependency: TypeScript and its kin, Angular templates, CSS
and shell. Lesson and chat code blocks go through it in `components/markdown.tsx`;
widgets call it over the bridge, `await highlight(code, 'ts')` from
'host-bridge:tutor', and draw the `[kind, text]` lines it returns as `tk-*`
spans.

**A session keeps the recipes it read.** It reads them once and copies its own
earlier widgets from history, so a change to the recipes reaches new sessions
only. The project is greenfield: reset the database rather than nudging old
sessions.

All of it is in both themes. `tests/widget-recipes.test.ts` checks each recipe
against what the VM exports, so `computed()` or `.key()` fails in CI rather
than at mount. It also checks that every class a recipe names is one the base
sheet draws. `/dev/widgets` (development only) mounts all six in the real
sandbox, with a theme toggle and the events each one sends.

**There is no `loading.tsx` on `/learn`, and adding one breaks the page.** On
Next 16.3.2 with Turbopack its streamed Suspense boundary leaves the resolved
content unhydrated on a hard load — complete HTML, inert page, no error
anywhere. `app/(app)/learn/[courseId]/page.tsx` carries the full account.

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

Each state message then **stays where it was sent**, and history is replayed
exactly as it went out. On Opus 5.5 a thinking block is valid only alongside
the conversation that produced it, and dropping old state messages (as the
tutor once did) edits that conversation: the API rejects the next turn with a
400 "bound to a different conversation", or discards the reasoning. Check a
session with `scripts/thinking-binding-probe.ts <sessionId>`. It replays the
session with enforcement on: the current replay must be accepted, and the old
one is the control that gets rejected.

A release that adds or rewords a tool still edits every stored session's
prefix, because `tools` comes first, and the API may answer that session's next
turn with a 400. Nothing works around it: the project is greenfield, so reset
the database (`pnpm db:reset --yes`) after such a change.

Verified live against the seeded course — the tutor's own reply cited the state
message ("the system says no running example is chosen yet"), which is the
channel doing its job. Measured stable prefix, re-measured on 2026-12-08 by
`countTokens` differences:

| layer | Aug 2026 | Dec 2026 |
|---|---:|---:|
| 0 — tools | 1,597 | 2,733 |
| 1 — platform prompt | 487 | 1,612 |
| 2 — course layer | 1,465 | 1,465 |
| **stable prefix** | **3,549** | **5,818** |

The growth is the widget work: `emitWidget`'s description now explains the
ASK job and the answer channel, and layer 1 gained the length budget and widget
guidance. The worked recipes stay out of it, behind `readReference`. Since
then `showPassage` joined the tools and `emitWidget` names six recipes, so
layer 0 is larger than the table says; it has not been re-measured.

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

**And the sandbox is not the budget — the harness is.** This was §19's last open
risk, and `scripts/measure-harness.ts` now answers it by running through the
real `GraderSandbox` port rather than reasoning about it. One warm box,
`node:22-alpine`, 512 MiB, 1 cpu, seven runs each, median:

| what runs | time | share of a warm submission |
|---|---:|---:|
| cold boot + trivial exec | 593 ms | once per session |
| exec floor (`true`) | 15 ms | — |
| a Node process that does nothing | 40 ms | — |
| `node --test`, 4 tests, JS | **154 ms** | **90%** |
| `node --test`, 4 tests, TS (type-stripped) | 213 ms | 93% |
| `vitest run`, the same 4 tests | **767 ms** | **98%** |

So the spike's guess was the right shape and the wrong magnitude: Vitest is
767 ms, not 1-5 s, but it is still **5× the built-in runner** and it is still
almost the entire wait. Tuning the sandbox buys nothing. Choosing the runner
buys everything — `node --test` over Vitest is 600 ms off every Run the learner
presses, and type-stripping costs 60 ms more on top.

Two things fell out of the same run:

- The per-test protocol works. A harness printing `AGENTTUTOR_RESULT:` came back
  through the port as three parsed tests in 65 ms, so `classify()`'s marker path
  is exercised, not assumed.
- **`npx` on a network-denied box hangs rather than fails.** `runCode` shelled
  out to `npx tsx`, and against an image without `tsx` baked in it does not
  error — it sits there for the full 20 s timeout and returns as if the
  learner's code were slow. One binary missing from the pinned image turned
  every demonstration the tutor tried to run into a 20-second stall with a
  misleading cause. Fixed: `runCode` now runs `node`, which strips types itself.

Vitest had to be measured in a lab box with egress to the registry, because
nothing on this machine has it baked into an image. That install is a build
cost, not a per-submission one; the run numbers above are from the same warm box
either way.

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
| widget markup cannot run script in the page | a probe widget's `onerror` logged from the page before the patch below; after it, the same widget mounts with the handler and its `javascript:` link gone |

**Markup was the hole the VM did not cover.** QuickJS isolates a widget's
JavaScript, but `@arrow-js/sandbox` builds the widget's *markup* in the real
page with `createElement`/`setAttribute`, and filtered nothing. An `on*=`
attribute, a `<script>` or a `javascript:` URL in a template therefore ran in
the window realm, because `script-src` carries `'unsafe-inline'` for Next's
bootstrap. Found by reading the sandbox source and confirmed live on 8 Dec.
`patches/@arrow-js__sandbox@1.0.6.patch`, applied by pnpm, puts a policy on both
renderer write paths (first render and every attribute patch):

- tags that execute, load or navigate become inert hidden spans, and `<form>`
  becomes a `<div>`;
- `on*` and `srcdoc` attributes are dropped;
- script URLs are dropped, including whitespace-split spellings and SMIL
  retargeting.

`tests/widget-markup-policy.test.ts` fails to load if the patch is missing. The
same patch restores the camelCase SVG tag names the compiler lowercases:
gradients, `clipPath` and filters used to vanish silently. Worth reporting
upstream. A nonce-based CSP without `'unsafe-inline'` would be the second layer.

The CSP result matters because the spike found `fetch` **exposed** inside the
VM while `document.cookie`, `window.location` and `localStorage` were blocked.
Egress containment rests entirely on this header, and it is now measured rather
than assumed.

## Where this departs from the blueprint

| Blueprint | Here | Why |
|---|---|---|
| §9.2 one `Sandbox` port (`write`/`exec`/`dispose`) | two ports — `GraderSandbox.grade()`, `BuilderSandbox.build()` | A session-shaped port invited a session-shaped implementation. Grading and course building share almost nothing: frequency, duration, authority, input trust, network, mounts. |
| §9.2 / §16 CubeSandbox as a compose service | Boxlite, embedded; no sandbox container, `/dev/kvm` passed to `next` and `builder` | CubeSandbox was chosen at v0.1.1 and is now a five-component cluster platform. Boxlite is a library with a Node SDK. It is *not* faster than Docker — it buys a hardware boundary on both paths and one runtime instead of two. |
| §9.3 30,000-token course layer, 6–7× saving | 5,818-token prefix; lesson bodies read on demand | Measured, not assumed. §9.3 and the spike both assumed the curriculum lives *in* the prompt; it lives on disk and arrives through `readLesson`. Re-run before these numbers inform pricing. |
| §10.3 `sandbox({source, state, events}) → {el, dispose}` | `sandbox(props, events?, hostBridge?) → ArrowTemplate`, mounted by calling it | The blueprint's sample does not compile. There is no `state` prop (context enters via the host bridge, as a one-shot async pull), one `output` channel rather than named events, and no dispose handle. |
| §10.3 "the agent emits Arrow" | the agent emits a **subset** of Arrow | The sandbox VM ships a reimplemented runtime, not `@arrow-js/core`. It exports only `component`, `html`, `nextTick`, `onCleanup`, `pick`, `reactive`, `svg`, `watch` — no `computed`, and `.key()` lives on component calls rather than on `html` templates. A model that knows Arrow writes valid Arrow this runtime cannot execute, so `emitWidget` states the surface explicitly. |
| §15.2 CSP as defence in depth | CSP `connect-src 'self'` as a load-bearing control | `fetch` is EXPOSED inside the widget VM — `document.cookie`, `window.location` and `localStorage` are not. A model-authored widget has real network egress, and this header is what contains it. |
| §12.1 no `session_messages`; `courseSnapshots.s3Key` | `session_messages` added; `snapshot_path` replaces `s3Key` | §9.1 rebuilds history from a table §12.1 never defined. §11.3 moved snapshots to the filesystem. |
| Appendix A `(creator)/courses/` | `(creator)/studio/`, then removed | Route groups add no path segment, so it collided with `(marketing)/courses/` and the build failed. Studio itself was removed on 8 Dec: courses are made in Create and published from their own page. |
| §19 Arrow "ecosystem is small" (Medium) | lower | Arrow reached 1.0 in June 2026 and was explicitly recast as a UI framework for agent-authored code. |
| §19 CubeSandbox "very young" (High) | replaced; the open risk moved, and is now measured | The unknown was harness speed, not sandbox choice. Measured: the harness is 90-98% of a warm submission. See below. |

## Not built yet

Known gaps found while verifying, not yet fixed:

- **New courses aren't graded.** The builder writes graded exercises, with
  tests proved against a reference solution (`lib/course/exercises.ts`), only
  when the course pins a grader image with its packages, which today means a
  rebuild of the seed course. A course new from Create has none, so its
  exercises have no tests and say so. Picking or building an image for a
  course's packages is the open part: per course, or per stack.
- **Repositories, steps 8 and 9.** The commit a course was built from is kept
  on its source, but the snapshot doesn't carry it yet, and a rebuild can't
  list which cited files changed since; and the measured check (a maintainer of a real
  repository scoring a built course) hasn't been run. Writers don't read the
  copy themselves yet; only the reviewer does.
- **Scanned PDFs, Word and PowerPoint** aren't read (see "Pictures from the
  sources").

Not in this repo: OAuth; Stripe, pricing and payouts; course refresh
(re-running a build when sources change).

- **A course cannot be edited after it is built.** Studio, which let an owner
  edit sources, queue curriculum changes and rebuild, was removed on 8 Dec.
  Changing a course now means starting again in Create. Snapshots are immutable
  and only the builder writes them, so any future editor collects changes for
  the next build rather than editing what learners are reading.
- **No course deletion, review view or analytics in the app.** They lived in
  Studio. Deleting is a SQL row delete (see "Starting over").
- **Marketplace search is unranked.** `lib/discovery` matches case-insensitively
  over name, description and tags and orders by recency. That is all it claims
  to do; ranking belongs in the database once there is traffic to rank against.

The seed course was written by hand, which is the point — Appendix B validates
the builder by having it reproduce those same 35 lessons from the same sources.
