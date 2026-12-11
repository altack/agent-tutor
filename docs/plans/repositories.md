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

## Decide at the start of the session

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

### 6. Explorer and the dossier (`lib/course/repo/dossier.ts`)

- An Opus 5.5 agent with the tools writes the dossier, held to a JSON schema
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

- The planner gets the onboarding template (the design's course shape, eight
  parts) and the dossier, not the raw files.
- Writers get the dossier and the tools; code is quoted verbatim and checked
  like citations. Rationale is labelled documented or inferred in the lesson.
- The reviewer gets the tools too, and fails secrets and unchecked quotes.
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

## Later (phase 4, not this session)

Hands-on first changes graded by the repository's own tests (a grader image
built from the repository); the tutor searching the pinned copy, for public
repositories only (private checkouts are deleted).

## Carried over from 11 Dec

- **Reading sources happens inside the Create request.** Goal check, up to
  20 pages and up to 20 linked pages share a 150 s budget now, but a proxy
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
