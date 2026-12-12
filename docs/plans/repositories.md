# Repositories as a source: implementation plan

Status: ready for the next session (written 11 Dec 2026). The design, its
evidence and the course shape are in `docs/design/images-and-repositories.md`
(Part 2); this is how to build it on the code as it stands after phase 1.

## What it is

A creator gives a git repository (and optionally a branch and a sub-path); the
builder reads it and writes an onboarding course: what the system is for, a
map, one request traced end to end, how to run it, why it is like this, the
conventions taught from real commits, and a first change. Every claim about
the code is cited to `path:line@commit` or a commit, and checked.

## Decided already (11 Dec 2026)

- **Private repositories: a token that is never saved.** Used for the clone
  and nothing else, held only for that step; the checkout is deleted when the
  build ends; a rebuild asks again.
- **Private code goes to the Claude API under the creator's responsibility.**
  "From repository" in Create states that private repository analysis is
  expected under a Claude Enterprise licence.
- Images came first (done), repositories next.

## Decided at the start of the session (11 Dec 2026)

- **Clone in the app, after the response.** Create stores the form and
  redirects to the build page at once; the app clones in the background
  (Next's `after()`, which runs even after `redirect`), the token held in
  that closure's memory only. The job waits in a `fetching` state the
  builder does not claim and is queued when the clone ends. An app restart
  mid-clone fails the job and the creator gives the token again.
- **The checkout gets its own folder**, `CHECKOUT_ROOT` (default
  `data/checkouts/<course>/`), writable by both processes: the builder mounts
  uploads read-only, so it could not delete a checkout kept there. The
  builder deletes it when the build ends; the reaper sweeps the rest.
- **The runner image needs git** (`node:22-bookworm-slim` has none).
- **Internal hosts: deferred.** `git.devops.buhlergroup.com` resolves to a
  public Azure address, so it passes the address guard today. Git's
  `http.curloptResolve` pins the checked address for the clone (no DNS
  rebinding between the check and the connection).
- **First real test: a private team repository on the company GitLab**, with
  a read-only token, reviewed by its maintainer. Which repository and which
  maintainer: still to name.
- **No spend control for now.** The build log reports spend at the end, as
  today.
- **Caps:** 500 MB, 50,000 files, 3 minutes for the clone; 20,000 files read
  by the survey. Tools built once, generic over a folder: the explorer first,
  then the writers. A local-path mode (`builder run --repo <dir>`) for
  development.

### Later the same session: simpler clone, local analysis

- **The clone stays plain** (the user's call): a shallow `git clone`
  (50 commits) with the token as a header, nothing more. Before a token is
  asked for, `git ls-remote` without one tells public from private, so a
  public repository never asks for one. Built: `lib/course/repo/git.ts`.
- **The analysis runs on a local model: Qwen 3.5 9B (`qwen3.5:9b`, about
  6.6 GB) through Ollama**, one model on every machine (`REPO_MODEL`
  overrides). It explores with the tools (step 5) and writes the whole
  dossier (step 6); Claude (Opus 5.5) plans, writes and reviews the lessons
  from the dossier (step 7). Considered and dropped the same day: Gemma 3
  12B (no native tool calling in Ollama's stock model), then Gemma 4 `e4b`.
- **Every request sets `num_ctx`** (default 32,768): Ollama's own default
  is a few thousand tokens, and past the window it drops the oldest
  messages silently, the instructions first.
- **The model downloads on first start:** Ollama runs as a compose service
  with a model volume; Create shows the download's progress, and repository
  courses wait until it is ready.
- **What this changes:** exploration no longer sends code to the Claude API,
  but lessons still quote it, so the licence notice stays, about excerpts.
  The cost estimate for the explorer ($1.80 to $5) becomes local compute
  time; on the development laptop (4 GB GPU) that may be long. The measured
  check gains a comparison: the same repository explored by Qwen and by
  Opus, scored by how many claims survive the citation check.

### The goal leads, not "onboarding" (the user, 11 Dec 2026)

A repository is not always a codebase to onboard someone to: it can be a
folder of washing-machine repair manuals. Nothing in the explorer assumes
what the repository holds or who the learners are. The creator's goal (the
course description from Create) is in the system prompt and in every
section's question. Three sections run for every course: what it is about,
**what the goal needs** (facts, procedures, rules, warnings, definitions,
examples, each cited), and the files to read first. The others (how the
material is organised, architecture, one request traced, how to run it,
conventions, decisions, who to ask) are picked by the local model from the
goal and the scan; architecture, trace and run-it are dropped where the scan
finds no code. The Create tile says "Code or documents in git". Step 7's
course shape must follow the same rule: the eight-part onboarding template
is one shape, used when the goal is onboarding.

### Measured on the development laptop (11 Dec 2026)

- `ollama show qwen3.5:9b`: capabilities `completion, vision, tools,
  thinking`; Q4_K_M, 9.0B, 262,144 native context. A tool call comes back as
  `message.tool_calls[].function {name, arguments}` (arguments parsed).
- RTX A2000 Laptop (4 GB) holds a fifth of it: Ollama runs it **78% CPU /
  22% GPU**, 7.4 GB resident at `num_ctx` 32,768. First load 42 s.
- **Reading 410 tokens/s, writing 5 tokens/s.** Writing dominates: a tool
  call is ~30 tokens (6 s), a section's JSON answer 500 to 1,500 (2 to 5
  min). A whole dossier is expected to take 30 to 60 minutes here; a GPU
  that holds the model should be ten times faster.
- First runs, thinking off: rounds of about 33 s, then one answer cut off at
  20 minutes (2,850 tokens written at 2.5 tokens/s with 19K tokens of
  conversation). The model repeated one search three times, though the
  result said to narrow it.
- For the end-to-end test, one section ("what the goal needs") and one
  lesson stand for the rest (the user's call).
- Dev: `pnpm exec tsx scripts/explore-repo.ts <checkout> --goal "..." [sections]` runs
  the scan, the explorer and the check on a folder, no database, and writes
  `explore-<name>.json`.

## The questions as they were put

1. **Where the clone happens.** The design put it on the builder, but the
   builder runs later, in another process, and the token may not be stored.
   Options:
   - **A (recommended): clone in the app, at submit.** The token stays in the
     request's memory, the checkout goes to `uploads/<course>/repo/`, the job
     is queued, and the builder deletes the checkout when the build ends. One
     path for public and private repositories. Cost: the app does the network
     and disk work, under the caps below.
   - B: hand the token to the builder in memory (a local endpoint only the app
     can reach). More moving parts, and a builder that isn't running loses it.
2. **Internal git hosts.** The address guard refuses private networks, which
   is right for web pages, but a team's repository may live on an internal
   host. An allowlist (`GIT_HOSTS_ALLOWED`, exact hostnames) that skips the
   private-address check for those hosts only?
3. **Which repository for the first real test, and which maintainer reviews
   the course** (design rule 12: the measured check for this phase).
4. **Phase 2 first?** The agentic writer (tools over sources instead of whole
   files) is what repositories need; doing it first also helps big PDFs.
   Recommended: build the tools once, use them for the explorer, then the
   writers.
5. **Caps:** 500 MB, 50,000 files, 3 minutes for the clone; 20,000 files read
   by the survey; per-build spend estimate shown before Build?

## Build order

Each step ends with tests; billed steps ask first.

### 1. Create: "From repository"

- A fourth source kind in `components/create/create-flow.tsx`: URL, branch
  (optional), sub-path (optional), token (optional; `type=password`,
  `autocomplete=off`, never echoed back, cleared after submit).
- The licence notice, always visible in this panel: private repositories are
  expected to be analysed under a Claude Enterprise licence, and that is the
  creator's call. A checkbox to acknowledge it when a token is given?
- URL forms to accept: `https://github.com/o/r(.git)`, GitLab, Azure DevOps
  (`https://dev.azure.com/org/project/_git/repo`), any https git URL. No ssh
  URLs (keys), no `file://`.
- One repository per course to start; it counts toward sources like a page.

### 2. Fetch (`lib/course/repo/fetch.ts`)

- `git clone --depth 50 --filter=blob:limit=1m --no-recurse-submodules
  --single-branch [--branch b]`, then record `git rev-parse HEAD`.
- Safety, all as `-c` options or environment, tested:
  - `GIT_TERMINAL_PROMPT=0`, `core.hooksPath=/dev/null`,
    `protocol.allow=never` with `protocol.https.allow=always`,
    `http.followRedirects=false` (a redirect could point inside), no LFS
    (`GIT_LFS_SKIP_SMUDGE=1`), `core.symlinks=false`.
  - The host passes `assertPublicHost` (or the allowlist) before the clone.
  - **The token never appears in argv, the URL, `.git/config`, logs or error
    messages**: pass it as `http.extraHeader` through `GIT_CONFIG_COUNT` /
    `GIT_CONFIG_KEY_0` / `GIT_CONFIG_VALUE_0`, and scrub it from any stderr
    shown. Basic auth per host: GitHub `x-access-token:<t>`, GitLab
    `oauth2:<t>`, Azure DevOps `:<t>`.
  - Size and file caps checked during and after; a timeout kills the clone.
- Nothing in the repository is executed.
- Delete the checkout in a `finally` at the end of the build (success or
  failure), and add checkouts to the existing reaper.

### 3. Secrets (`lib/course/repo/secrets.ts`, pure)

- Exclude from everything the models see: `.env*`, `*.pem`, `*.key`,
  `id_rsa*`, `*.p12`, `credentials*`, `secrets.*`, kube configs, and any line
  with a high-entropy token or a known key shape (AWS, GitHub, Azure, Slack,
  private key headers).
- The reviewer fails any lesson that quotes an excluded file or a flagged
  line. Tests with fixtures for each pattern.

### 4. Survey (`lib/course/repo/survey.ts`, deterministic)

The facts the explorer starts from, as one JSON document:

- tree with sizes; languages by extension; entry points;
- manifests and scripts (`package.json`, `pyproject.toml`, `go.mod`,
  `pom.xml`, `*.csproj`, `Cargo.toml`, `Makefile`, `Dockerfile`);
- READMEs, `docs/`, CONTRIBUTING, CODEOWNERS, ADR folders (`docs/adr`,
  `doc/architecture/decisions`, `adr/`);
- CI (`.github/workflows`, `.gitlab-ci.yml`, `azure-pipelines.yml`);
- **i18n**: locale and message files (`locales/`, `i18n/`, `*.po`, `*.xlf`,
  `messages.*.json`) and how strings are looked up;
- tests: layout and runner; diagrams (`.png .svg .drawio .puml .mmd`);
- history: most-changed files, recent activity, commits whose messages read
  like decisions ("migrate", "replace", "switch to", "because", "instead").

### 5. Tools over the checkout (`lib/course/repo/tools.ts`), phase 2's core

`list(dir)`, `read(path, from, to)` (numbered lines), `search(pattern, glob)`
(`git grep`), `history(path)`, `show(commit)`, and `look(image)`, which reuses
`lib/course/image-cards.ts`. Every path is resolved with `realpath` and must
stay under the checkout; secrets are filtered here, not in the prompt. Output
capped per call. Tested against a fixture repository built in the test.

### 6. Explorer and the dossier (`lib/course/repo/dossier.ts`, `explorer.ts`)

**Rebuilt the same day as an agent with a skill** (the user's idea, 11 Dec
2026): the Claude Agent SDK (the library form of `claude -p`) runs the loop,
compaction included, and `skills/map-repository/SKILL.md` holds the method
(orient, read for the goal, look back through history, cite every fact).
The agent gets our five tools as in-process MCP tools and nothing else
(`tools: []`), no settings from disk (`settingSources: []`, because a cloned
repository's `.claude` hooks and MCP servers would otherwise run), an empty
folder of its own as `cwd` and `HOME`, and a minimal environment. Its final
answer is the whole dossier as structured output (`dossierSchema`: every
section described by its task; three always required). The citation check
is unchanged.

`REPO_EXPLORER=anthropic|ollama` picks the provider; `REPO_MODEL` the model
(Sonnet 5.5 at high effort, or `qwen3.5:9b`, by default). For Ollama the agent talks to its
Anthropic-compatible API, which Ollama documents for Claude Code; Anthropic
doesn't support non-Claude models in Claude Code, so an SDK update could
break that path. That API can't set the window per request, so the app
makes a copy of the model with `num_ctx` 131,072 built in
(`reader-qwen3.5-9b:128k`, through `/api/create`; the window is the tag, so
changing `REPO_MODEL_CTX` makes a new copy), and the agent compacts at 100K.

Wiring tests with small models (11 Dec): the SDK talks to Ollama and Qwen
3.5 9B called our tools for 14 turns in 4.7 min, but at 89% CPU each reply
takes 25–80 s. `phi4-mini` returned tool calls filled with the tool's schema
instead of arguments, so nothing ran. Qwen3 4B (instruct 2507) keeps an
attention cache in every layer: 128K took 20 GB and swapped WSL, so the
wiring test runs it at 32K (below the 100K compaction point, fine for one
section, watched through the log's tokens-in). At 32K it called our tools
with real arguments (six to eleven per turn), but wrote at 0.6 tokens/s by
18K tokens, slower than Qwen 3.5 9B's 2.5: on a CPU, attention over the
whole conversation in every layer costs more than the extra size. Smaller
isn't faster here. Ollama sends no bytes while a tool call is written, so
Claude Code's stream watchdog (set for a cloud API) cut and resent each
4th-turn request after 5–6 minutes; the Ollama path now sets
`CLAUDE_STREAM_IDLE_TIMEOUT_MS` to its 30-minute maximum.

First full run (11 Dec), Sonnet 5.5 at high effort through the API, one
section ("what the goal needs") on agent-tutor, goal "Get a new developer
productive on this codebase": 26 points kept, 0 dropped, 8 questions, 265 s,
$0.77. The points are specific and cited (setup steps, the 5433 cluster and
the commit explaining it, the builder worker, WSL quirks); the questions
catch real drift (README's test count against HANDOFF's, scripts outside the
repo, a contradictory "Not built yet"). The final answer was refused three
times by the schema check (once without `questions`, twice with
`essentials` not an object) before the fourth fit: about 150 s and part of
the cost. The transcript goes with the agent's temporary folder, so the log
now shows each answer attempt's shape (two levels deep). A second run on the
same setup answered first time (32 kept, 88 s, $0.28), so the refusals are
intermittent. The SDK doesn't constrain the answer: it validates it and
asks again, and its docs name deep nesting as the usual cause. The answer
was five levels deep, and five sections were a single list wrapped in an
object (`essentials: {points: [...]}`), the level the refusals were about.
Those sections are now the list itself; `decisions` lost its own `question`
field (everything unknown goes in `questions`); and the skill was cut to
what the tools and the schema don't already say (now about 250 words). Three runs after: all answered first time, 0 dropped,
20–31 points, 66–86 s, $0.20–0.27 each. The Docker image ships the full production install, not Next's traced
subset: the builder bundle keeps its packages external, and the SDK (with
its native Claude Code binary) is the first package only the builder loads.
Checked: `pnpm install --prod --frozen-lockfile` on Linux brings the SDK, its
linux-x64 binary and the MCP SDK, and the SDK imports. The image itself was
not built here (no Docker on the laptop). The install steps now also copy
`patches/`: the `@arrow-js/sandbox` security patch has been required since
8 Dec and the Dockerfile never copied it, so the image build was broken
before this change.

Before that, the first version (replaced):
The local model (above) writes it one section at a time, the
sections chosen by the goal (see "The goal leads"), each a conversation of
up to 12 rounds of tool calls and then an answer held to the section's JSON
schema (Ollama `format`, applied after the thinking). Thinking is on. The
window is 64K (`REPO_MODEL_CTX`); exploring stops when less than 12K would
be left for the answer, since Ollama drops the oldest messages of a prompt
that doesn't fit. The checked dossier is stored on `build_jobs.dossier`; the
builder stops after it until step 7 exists.

No workarounds around the model (the user, 11 Dec 2026): an earlier version
shortened old tool results, refused repeated calls, capped answers and
stopped replies of blank space, all to compensate for the laptop's speed or
for thinking being off. They were removed; the cause is the hardware, and
the fix is a machine whose GPU holds the model.

- Originally: an Opus 5.5 agent with the tools writes the dossier, held to a JSON schema
  (structured outputs, as the goal check does): domain and glossary;
  architecture (modules, dependencies, data model, one or two request traces,
  each step `path:line`); decisions (context, choice, alternatives,
  consequences, `documented` with a link or `inferred` with evidence and a
  question for a maintainer); conventions (i18n, errors, logging, config,
  tests, naming, branching and review), each with a real commit as its
  example; the developer loop; people; twenty landmark files; open questions.
- **Every citation is checked deterministically** against the checkout: the
  file exists at that commit and the quoted text is on those lines. Claims
  that fail are dropped and logged, not repaired by the model.
- Open questions are shown on the build page for the creator (and folded
  into the next build once answered: later).

### 7. Plan, write, review, figures

- The planner gets the dossier and the creator's goal, not the raw files.
  The course's shape follows the goal; onboarding is one goal among many.
- Writers (Opus 5.5) get the dossier and the tools; code is quoted verbatim
  and checked like citations. Rationale is labelled documented or inferred
  in the lesson.
- The adversarial review runs after the lesson is written, on Opus 5.5 like
  the writer (the existing course review, `REVIEW_MODEL`), with read access
  to the copy through the same tools so it can check claims against the
  repository itself, not only the dossier. It fails secrets and unchecked
  quotes.
- The explorer is the only part on a cheaper or local model (Sonnet 5.5 at
  high effort, or Qwen through Ollama): it gathers evidence, which the host
  checks; Opus writes and judges.
- First test: one lesson from the one "what the goal needs" section.

Built (11 Dec): the dossier becomes a source (`lib/course/repo/fact-sheet.ts`:
every fact with its `path:line "quote"` citations, the open questions last),
named by the repository's uri, and the build runs as for any other source.
The review gets the copy: both reviewer and author can call the explorer's
five read-only tools (`REVIEW_REPO_READS` per answer, default 20) and cite
`repo:<path>`; the host checks such a quote against the redacted file, and
records what each side read with its usage. Writers get the fact sheet only,
for now. `scripts/repo-course.ts` makes a repository course from a local
checkout; `BUILDER_MAX_LESSONS` cuts the plan for test builds.

First lesson (11 Dec), agent-tutor at commit ca89af6 (the WSL copy's last
commit, before the redesign), goal "Get a new developer productive on this
codebase", explorer Sonnet 5.5, the rest Opus 5.5, figures off: all nine
sections filled the goal called for, 100 facts kept, 1 dropped, 8 questions
($0.35, 122 s); a plan of 10 lessons in 5 phases, cut to the first; the
lesson "What AgentTutor Is and Where Things Stand" in a mentor's voice, with
steps, cards and callouts; the review read the repository once and found
nothing (494 tokens out); a checkpoint of 6 questions; published v1.0.0 in
215 s. Three claims checked by hand against the commit held.
- Figures: the architecture map and the request trace, through the existing
  figure pass.
- Pictures in the repository (diagrams, screenshots in docs) go through the
  phase 1 pipeline; relative image links in markdown now resolve, because the
  folder is there (`resolveImages` with a local resolver).

### 8. Snapshot and freshness

- The snapshot records the repository URL (never the token), branch,
  sub-path and commit.
- A rebuild against a newer commit lists which cited files changed, so the
  creator sees which lessons may be stale before publishing.

### 9. The measured check

One real repository, built end to end, reviewed by one of its maintainers
against the design's twelve rules; their corrections become the first
maintainer answers. Then cost per build measured against the estimate
(explorer $1.80 to $5).

### After step 7: lessons that are easier to follow (11 Dec, evening)

The user found the first lesson grounded but hard to follow. The writer's
style now carries what learning research backs (README "What a lesson is
made of"), and the review a `load` finding. The same course rebuilt from the
same commit (`scripts/repo-course.ts --course`): explorer 114 facts kept, 0
dropped, $0.58 in 189 s; plan 14 lessons in 4 phases (was 10); the first
lesson 825 words (was 987), one prediction answered on the next screen (was
six rhetorical questions), and it got a recall check. Spend about $1.10 with
the review. The stack section still names six technologies at once because
the plan's objective listed all six; the review, one call and no repository
reads, didn't flag it. The database was wiped afterwards at the user's
request, so neither build is kept.

### The container image (11 Dec, evening)

Built with Podman: the image holds the SDK and its Linux binary, which runs.
It needed two fixes on the way: `patches/` copied into both install stages,
and `lib/db` opening the database on first use (it threw on import without
`DATABASE_URL`, which `next build` hits). Compose's builder service now runs
`work`. A real build of is-plain-obj then ran in the containers (sandbox off)
and published in 394 s; compose now keeps its data in named volumes and
creates its tables with a `migrate` service.

## Later (phase 4, not this session)

Hands-on first changes graded by the repository's own tests (a grader image
built from the repository); the tutor searching the pinned copy, for public
repositories only (private checkouts are deleted).

## Carried over from 11 Dec

- **Reading sources happens inside the Create request.** Goal check, up to
  40 pages and up to 20 linked pages share a 150 s budget now, but a proxy
  with a shorter timeout would cut the request and leave a course with
  sources and no build job. Repositories make this worse (a clone takes
  longer), which is one more reason for decision 1: if the clone moves to
  the builder, move page reading there too and let Create only store the
  form.
- **Web page text keeps site navigation** ("Supported Versions: 19 / 18 /
  17 ..." on the Postgres docs). A readability-style main-content extraction
  in `htmlToText` would cut the noise before the planner sees it.
- **The goal check's limit is per server process** (40 per creator per 10
  minutes, in memory). Fine for one app server; several need a shared
  counter.
- **Lessons can't be read while a build is writing them**; a build publishes
  everything at the end.
- Office files (Word, PowerPoint) need LibreOffice; scanned PDFs need OCR.
- The phase 1 measured check (reader accuracy on a small labelled set of real
  PDFs) is still to do.
