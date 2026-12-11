# Images in sources, and git repositories as a source

Status: accepted 11 Dec 2026. Phase 1 (images) built and tried on one paid
build from a generated PDF: PDFs read with LiteParse
(`lib/course/pdf-source.ts`), pictures from pages and markdown, the two-look
reader (`lib/course/image-cards.ts`), `:::figure` in lessons, snapshots and
the reader. Still to do in phase 1: the measured check on real PDFs, scanned
PDFs, Word and PowerPoint (need LibreOffice), and redrawing cluttered
diagrams. Repositories are built through step 7 of
`docs/plans/repositories.md`, which supersedes this document's repository
design where they differ (a plain shallow clone, an agent with a skill, the
goal leading).

Two requests:

1. **Images.** A course should use the pictures in its sources (diagrams,
   charts, screenshots in PDFs, documents and repositories). The writer should
   ground claims in them, and show the useful ones inside the lesson.
2. **Repositories.** A creator should be able to point at a git repository and
   get a course that onboards someone to it: domain, architecture, decisions,
   conventions such as i18n, and the way to make a first change.

They share one change underneath: **the lesson writer becomes an agent that
looks things up**, instead of a single call that receives 60,000 characters of
whole files. A repository does not fit in a prompt, and a picture cannot be
quoted; both need a writer that can open a file at a line range, search, and
ask a question about an image while it writes.

## What exists today (the starting point)

- Sources are flat text files under `data/uploads/<course>/`. Uploads accept
  text formats only; **PDFs are refused** (upload and URL), and web pages are
  reduced to text with every image dropped (`lib/course/ingest.ts`).
- The planner sees a 3,000-character excerpt of each source; each lesson's
  writer gets whole mapped sources, up to 60,000 characters, in one call
  (`writeLesson` in `lib/course/builder.ts`).
- The reviewer checks every claim by verbatim quote against source text
  (`lib/course/course-review.ts`). That is the right tool for code and prose,
  and circular for an image: quoting the AI's own description of a picture
  proves nothing about the picture.
- Figures (interactive diagrams the builder draws) always render at the **top**
  of a lesson, not next to the text that explains them.
- The figure agent already runs a tool loop with a network-less sandbox and a
  look-at-it step (`lib/course/figures.ts`, `lib/sandbox/workshop.ts`): the
  same machinery an image reader and a repository explorer need.

## Part 1: images in sources

### What the evidence says

Pictures help a lot when they carry what is being taught, sit next to the
words about them, and are pointed at; they hurt when they decorate. Lab
medians (Mayer 2024): multimedia d = 1.35, coherence 0.86, spatial contiguity
0.82, temporal contiguity 1.31, signaling 0.69, pre-training 0.78. Across 29
reviews, contiguity and signaling had the largest benefits, more so for
complex material and paced formats such as a narrated lesson (Noetel et al.
2022). Learners read the text and glance at the picture unless the text sends
them to it (Schmidt-Weigand et al. 2010; Renkl & Scheiter 2017). And vision
models read printed labels well but misread arrows, directions, dense layouts
and values off axes: the best model scores 63% where people score 93% on
chart reasoning (ChartMuseum 2025), 58% on counting flowchart nodes
(FlowLearn 2024).

The rules:

1. **Keep by function, drop the rest.** Keep what shows structure, a process,
   data, or a real screen the learner will meet. Drop decoration, logos,
   stock photos, and pictures whose structure does not match the lesson's
   task (coherence; seductive details, Harp & Mayer 1998, Rey 2012; decorative
   pictures dilute instructional ones, Lenzner et al. 2013; Schnotz & Bannert
   2003). A picture of text (a code or terminal screenshot) becomes text.
2. **Transcribe to a structured, grounded card.** Type and purpose; labels
   verbatim; entities; relations as (from, to, label); for charts the axes,
   units, printed values and trend. What is visibly there is kept apart from
   interpretation, each item with a confidence. One card grounds the writer,
   the reviewer and the long description.
3. **Inline, beside the paragraph that uses it.** Never a gallery, never only
   at the top. In a narrated lesson the figure is on screen while the voice
   covers it (contiguity, Ginns 2006, Schroeder & Cenkci 2018 g = 0.63).
4. **The text points at it, in the figure's own words.** "In Figure 2, follow
   the arrow from Queue to Worker." Strong cues for beginners, lighter for
   advanced courses, where they can hurt (Richter et al. 2016, 2018; Kalyuga
   et al. 1998).
5. **Captions state the takeaway** in one sentence of key terms, numbered, and
   credited: "From Architecture.pdf, p. 12" (Adesope & Nesbit 2012).
6. **Reuse the real thing; redraw the cluttered thing.** The team's own
   diagram or the actual UI is reused, because recognising it is the point.
   A large, low-resolution or differently-worded diagram is redrawn simpler
   by the figure agent, checked against the card, split into steps if big
   (Butcher 2006; diagram size hurts, Störrle 2014).
7. **Name the parts first, one complex figure per section** (pre-training,
   Mayer et al. 2002; segmenting, Rey et al. 2019).
8. **Make the learner use it.** One prompt per figure: trace a path, predict,
   explain a link (self-explanation prompts g = .55, Bisra et al. 2018;
   Bodemer et al. 2004). It can be the section's checkpoint question.
9. **The diagram's level matches the task.** For code work, design-level
   diagrams; analysis-level models can hurt comprehension (Scanniello et al.
   2018).
10. **Accessible by default.** WAI categories: decorative gets `alt=""`,
    informative a short alt, complex a short alt plus a long description from
    the checked card; charts also as a table.
11. **Checks against misreading.** Every name and number on the card is
    looked up in the source's own text (caption, nearby paragraphs, the PDF
    text layer, the code for an architecture diagram); a second read on crops
    compares the relations; only printed values are cited; where picture and
    text disagree the text wins; low-confidence figures go to the creator.
12. **Measure on our own sources.** Benchmarks date fast: a small labelled set
    of real creator PDFs, scored on relations and values, before and after
    any change to the reader.

### The pipeline

```
upload / URL / repository
   │
app ───── reads it at upload (LiteParse for PDFs), stores text and pictures
   │
builder ─ 1 extract ─ PDF: text layer per page, embedded images, and pages
        │             with drawn figures rendered; web pages: <img> with alt;
        │             repositories: image files and diagrams-as-code
        ─ 2 read ──── one vision call per image (parallel, cached by hash):
        │             classify, keep or drop, write the card; drawn figures
        │             located on the page, cropped, crop checked by a look
        ─ 3 check ─── card labels and numbers against the source text;
        │             second read on crops for diagrams with many relations
        ─ 4 plan ──── cards are part of the source inventory
        ─ 5 write ─── the writer places `:::figure <id>`, points at it,
        │             captions it, and may ask `look(image, question)`
        ─ 6 review ── claims about a figure checked by an independent look
        ─ 7 publish ─ used images into the snapshot, resized, metadata stripped
```

**Extracting PDFs** uses LiteParse (Apache-2.0, PDFium underneath, local, no
OCR), at upload in the app, as the user suggested. Embedded raster images come
out with their page and box; a figure drawn with vector commands has no image to
extract, so its shapes are clustered into a region, cropped from a 200 DPI page
render, and its stray labels taken out of the text. The LiteParse agent skill's
advice (parse once, search the saved text, look at one page at modest DPI only
when the text cannot answer) becomes the behaviour of the phase 2 tools rather
than a prompt: the builder's agents have no shell.

**The look tool** is the sub-agent the request describes: while writing a
section, the writer asks a question about one image ("which service writes to
the queue?") and a fresh vision call answers from the picture alone, saying
what is visible and what is inferred. That needs the agentic writer (phase 2);
phase 1 gives the writer the cards.

**In the lesson,** `:::figure <id>` renders one `<figure>`: the image, a
numbered caption with the takeaway and the credit, and a "Describe" disclosure
with the long description. It counts as one block, so narration and slides
stay in step, and the narration script refers to it while it is on screen.


## Part 2: git repositories

### Who it is for and what "working" means

A team lead or senior engineer points at the team's repository; a new team
member takes the course in their first days. Working means the newcomer can
explain what the system is for, find their way to the code for a given
behaviour, say why a few key things are the way they are, follow the team's
conventions, and make a first real change, sooner and with more confidence
than from the README and a mentor alone. The course supports the mentor; it
does not replace them (rule 11 below).

### What the evidence says to build

Sources are listed at the end. The onboarding evidence is mostly qualitative,
from single companies; the instructional evidence is strong but measured on
students. These rules follow from where they agree.

1. **One-page map, then concrete within minutes.** Purpose, glossary, main
   modules, how the team works; then trace one real request end to end. No
   long architecture lecture up front: newcomers who started from the
   architecture did worse than those who started from small tasks (Sim & Holt
   1998); good starts gave a structural overview then low-level tasks
   (Dagenais et al. 2010); control flow is understood before the domain model
   (Pennington 1987).
2. **Claims as hypotheses with beacons.** "Pricing lives in `billing/`; you
   can tell from `PriceRule`." Comprehension is hypothesis-driven and
   confirmed by beacons (Brooks 1983).
3. **Rationale is the core, and its provenance shows.** "Why is it like this"
   is among the most-asked and least-answered questions (Ko et al. 2007, 44%
   unmet; LaToza et al. 2006; LaToza & Myers 2010, the top category).
   Decisions are mined from ADRs, docs, commit messages and PRs, written as
   context, decision, alternatives, consequences, and labelled **documented**
   (with a link) or **inferred**. Never invented: most repositories have few
   or no ADRs (Buchgeher et al. 2023), and nobody has measured the harm of a
   confident wrong rationale.
4. **Conventions are policies, taught from the repository's own history.**
   i18n, error handling, logging, tests: each shown on a real past commit with
   labelled steps, then a similar task (LaToza & Myers 2010 on "policies";
   Soloway & Ehrlich 1984 on conventions; subgoal labels, Margulieux et al.).
5. **Exercises follow how developers actually search.** An entry point, its
   neighbours, a subsystem, then cross-cutting concerns (Sillito et al. 2006);
   what it does before what it is for (Schulte 2008; Xie et al. 2019).
6. **Read before write.** Predict what a request or test will do, check,
   investigate, modify, then make (PRIMM, Sentance et al. 2019).
7. **Runtime, not only structure.** "What code caused this state?" is the most
   unmet need (Ko et al. 2007, 61%): teach running, reproducing and observing.
8. **Fade support, and let experts skip.** Worked example, then a completion
   problem, then an independent change (Renkl & Atkinson 2003); experienced
   developers lose from the scaffolding (expertise reversal, Kalyuga et al.
   2003), so each phase opens with a test-out check.
9. **End on a whole, real first change, described honestly.** Whole tasks
   (4C/ID, van Merriënboer et al. 2002); never labelled "easy" ("good first
   bugs" surprised newcomers, Labuschagne & Holmes 2015).
10. **Retrieval with feedback, spaced.** Checkpoints that ask, not summaries
    that repeat (Roediger & Karpicke 2006; Adesope et al. 2017), and a
    follow-up quiz days later (Cepeda et al. 2006).
11. **Point to people.** Code owners, channels, review norms, who to ask;
    newcomers avoid asking (Begel & Simon 2008) and social connection is the
    biggest remote-onboarding problem (Rodeghero et al. 2021).
12. **A maintainer reviews it.** Expert-guided tours beat AI-only ones by 26
    points on quizzes (83% vs 57%, LACY 2026); generated tours run redundant
    and low-level (Balfroid et al. 2024). Missing rationale becomes questions
    for a maintainer, answered once, folded into the next build.

### The pipeline

```
creator: URL (+ branch, optional sub-path) or an uploaded repository file
   │
builder ─ 1 fetch ──── shallow clone at a pinned commit, limits, secrets scan
        ─ 2 survey ─── deterministic: tree, languages, manifests, READMEs,
        │              docs/, ADRs, CODEOWNERS, CI, locale files, tests,
        │              diagrams, git history (hot files, decision-like commits)
        ─ 3 explore ── agent with read-only tools writes the DOSSIER (below),
        │              every item cited to file:line@commit or a commit/PR
        ─ 4 questions ─ what it could not ground goes to the creator
        ─ 5 plan ───── the onboarding template, filled from the dossier
        ─ 6 write ──── agent writers with the same tools; code quoted verbatim
        ─ 7 review ─── the adversarial reviewer checks quotes against the files
        ─ 8 figures ── architecture map and request trace as interactive figures
        ─ 9 publish ── snapshot pinned to the commit
```

**Fetch.** On the builder (the app only enqueues). `git clone --depth 50
--filter=blob:limit=1m --no-recurse-submodules --single-branch`, no LFS,
symlinks not followed, the host checked against the same public-address guard
web pages use, caps on size (say 500 MB) and files (say 50,000), a timeout.
Nothing in the repository is executed. Files that look like secrets (`.env*`,
keys, credentials, high-entropy tokens) are excluded from everything the
models see, and the reviewer fails any lesson that quotes one.

**Survey.** Cheap and deterministic, so the expensive agent starts from facts:
the tree with sizes, languages by extension, package manifests and scripts,
READMEs and `docs/`, ADR folders, CONTRIBUTING, CODEOWNERS, CI workflows,
locale and message files (i18n), test layout, entry points, diagram files
(`.png .svg .drawio .puml .mmd`), and the history: most-changed files, recent
activity, commits whose messages read like decisions ("migrate", "replace",
"switch to", "because").

**The dossier.** Written by an explorer agent with read-only tools (`list`,
`read` with line ranges, `search` over the tree, `history` and `show` for a
path or commit), in the network-less box the figure agent already uses. It is
the course's single source of truth about the repository:

- **Domain:** what the product does, for whom; a glossary of the domain terms
  as they appear in code and docs.
- **Architecture:** modules and layers, dependencies between them, the data
  model, and one or two request traces end to end, each step a file and line.
- **Decisions:** each with context, choice, alternatives, consequences, and
  `documented` (link) or `inferred` (evidence, and a question for a
  maintainer).
- **Conventions:** i18n, errors, logging, configuration, testing, naming,
  branching and review; each with a real past commit as its worked example.
- **Developer loop:** install, run, test, debug, release, as the repository
  states it.
- **People:** code owners, contribution rules, where to ask.
- **Landmarks:** the twenty files a newcomer should know, and why.
- **Open questions:** what it could not ground.

**The course shape**, from the rules above:

1. Orientation: purpose, users, glossary, the one-page map (rule 1).
2. Follow one request: a traced path through the layers (rules 1, 5, 7).
3. How it runs: the developer loop, reproducing and observing (rule 7).
4. Why it is like this: the decisions, documented and inferred (rule 3).
5. One phase per major area, each read-before-write (rules 2, 5, 6).
6. Conventions, each from a real commit, then a similar task (rules 4, 8).
7. Your first change: a whole task, honestly sized (rule 9).
8. Who to ask and how work flows (rule 11), and a spaced quiz (rule 10).

**Exercises.** Phase one: code-reading checks the platform can grade today
(predict, trace, find, explain a decision), as checkpoints and quizzes.
Phase three: hands-on changes graded by running the repository's own tests,
which needs a grader image built from the repository (dependencies installed,
network-less), the step `grader/` already takes for a course's runtime.

**Freshness.** The snapshot records the commit. Rebuilding against a newer
commit shows which cited files changed, so the creator sees which lessons may
be stale before republishing. Out-of-date onboarding documentation is the
common failure this prevents.

**The tutor.** While learning, the tutor can answer from the pinned copy:
a read-only search over the files the course was built from (phase two).

### What it costs (estimates, to be measured)

Opus 5.5 at $4 per million input tokens and $20 per million output.

- Explorer: 300k to 1M tokens in, 30k to 60k out: about **$1.80 to $5** per
  build.
- Writers with tools: about twice today's per-lesson cost, because they read
  what they need instead of receiving it.
- Image reading, on Sonnet 5.5 ($2 / $10 per million tokens, half of Opus):
  two looks per kept diagram or chart, each a few thousand tokens in and,
  with thinking, a few thousand out: about **$0.03 to $0.05 per picture**
  (twice that on Opus; the first estimate, $0.02, left thinking out), so a
  40-figure PDF is $1 to $2. Cached by picture, so a rebuild pays nothing for
  them. To be measured.

## Phases

1. **Images (first).** PDF uploads and links; extraction from PDFs, web
   pages and markdown; the reader and its cards with checks; `:::figure` in
   lessons, the snapshot and the player; writer and reviewer instructions;
   narration that points at figures. The writer stays one call, given cards.
2. **The agentic writer.** Writers and reviewer get tools over the sources
   (`read` a range, `search`, `look` at an image) instead of whole files.
   Needed by repositories, and lets images be asked about on demand.
3. **Repositories, read-only.** Fetch, survey, dossier, maintainer questions,
   the onboarding template, code-reading checkpoints, freshness by commit.
4. **Hands-on in the repository.** A grader image built from the repository
   so a first change is graded by its own tests; the tutor searching the
   pinned copy while the learner works.

Each phase ends with a measured check on real material: phase 1 on a small
labelled set of PDFs (reader accuracy on relations and values); phase 3 with
a maintainer of a real repository reviewing the generated course (rule 12).


## Decisions (made 11 Dec 2026)

1. **Private repositories use an access token that is never saved.** The
   creator gives a read-only token with the URL; it is used for the clone and
   nothing else, held only for that step, and the checkout is deleted when the
   build ends. A rebuild asks for a token again. Consequence: the tutor cannot
   search a kept copy of a private repository (phase 4 changes accordingly).
2. **Private code goes to the Claude API under the creator's responsibility.**
   "From repository" in Create states that analysing a private repository is
   expected to happen under a Claude Enterprise licence, and that this is the
   creator's call.
3. **Images first, then repositories.**

## Sources

Every DOI was checked against Crossref by the research pass on 11 Dec 2026.

**Onboarding and comprehension**

- Sim & Holt 1998, The ramp-up problem in software projects, ICSE. https://doi.org/10.1109/ICSE.1998.671389
- Begel & Simon 2008, Novice software developers, all over again, ICER. https://doi.org/10.1145/1404520.1404522
- Dagenais et al. 2010, Moving into a new software project landscape, ICSE. https://doi.org/10.1145/1806799.1806842
- Steinmacher et al. 2015, Barriers faced by newcomers to OSS (SLR), IST 59. https://doi.org/10.1016/j.infsof.2014.11.001
- Steinmacher et al. 2016, Overcoming open source project entry barriers with a portal for newcomers, ICSE. https://doi.org/10.1145/2884781.2884806
- Labuschagne & Holmes 2015, Do onboarding programs work?, MSR. https://doi.org/10.1109/MSR.2015.45
- Ju et al. 2021, A case study of onboarding in software teams, ICSE. https://doi.org/10.1109/ICSE43902.2021.00063
- Rodeghero et al. 2021, Remote onboarding of software developers during a pandemic, ICSE-SEIP. https://doi.org/10.1109/ICSE-SEIP52600.2021.00013
- Nam et al. 2024, Using an LLM to help with code understanding, ICSE. https://doi.org/10.1145/3597503.3639187
- Balfroid et al. 2024, Towards LLM-generated code tours for onboarding, NLBSE. https://doi.org/10.1145/3643787.3648033
- Larsen et al. 2025, An LLM assistant for software project onboarding, FSE Companion. https://doi.org/10.1145/3696630.3728719
- Kara et al. 2026, LACY: simulating expert mentoring for software onboarding with code tours, FSE Industry (preprint). https://arxiv.org/abs/2603.25391
- Sillito et al. 2006, Questions programmers ask during software evolution tasks, FSE. https://doi.org/10.1145/1181775.1181779
- Ko et al. 2007, Information needs in collocated software development teams, ICSE. https://doi.org/10.1109/ICSE.2007.45
- LaToza et al. 2006, Maintaining mental models, ICSE. https://doi.org/10.1145/1134285.1134355
- LaToza & Myers 2010, Hard-to-answer questions about code, PLATEAU. https://doi.org/10.1145/1937117.1937125
- Xia et al. 2018, Measuring program comprehension, TSE 44(10). https://doi.org/10.1109/TSE.2017.2734091
- Brooks 1983, Towards a theory of the comprehension of computer programs, IJMMS 18(6). https://doi.org/10.1016/S0020-7373(83)80031-5
- Soloway & Ehrlich 1984, Empirical studies of programming knowledge, TSE SE-10(5). https://doi.org/10.1109/TSE.1984.5010283
- Pennington 1987, Stimulus structures and mental representations, Cognitive Psychology 19(3). https://doi.org/10.1016/0010-0285(87)90007-7
- von Mayrhauser & Vans 1995, Program comprehension during software maintenance and evolution, IEEE Computer 28(8). https://doi.org/10.1109/2.402076
- Jansen & Bosch 2005, Software architecture as a set of architectural design decisions, WICSA. https://doi.org/10.1109/WICSA.2005.61
- Tang et al. 2006, A survey of architecture design rationale, JSS 79(12). https://doi.org/10.1016/j.jss.2006.04.029
- Buchgeher et al. 2023, Using architecture decision records in open source projects, IEEE Access 11. https://doi.org/10.1109/ACCESS.2023.3287654

**Instruction**

- van Merriënboer et al. 2002, Blueprints for complex learning: the 4C/ID-model, ETR&D 50(2). https://doi.org/10.1007/BF02504993
- Collins, Brown & Newman 1989, Cognitive apprenticeship. https://doi.org/10.4324/9781315044408-14
- Renkl & Atkinson 2003, Structuring the transition from example study to problem solving, Ed. Psychologist 38(1). https://doi.org/10.1207/S15326985EP3801_3
- Kalyuga et al. 2003, The expertise reversal effect, Ed. Psychologist 38(1). https://doi.org/10.1207/S15326985EP3801_4
- Margulieux, Guzdial & Catrambone 2012, Subgoal-labeled instructional material, ICER. https://doi.org/10.1145/2361276.2361291
- Sentance, Waite & Kallia 2019, Teaching computer programming with PRIMM, CSE 29(2-3). https://doi.org/10.1080/08993408.2019.1608781
- Schulte 2008, Block Model, ICER. https://doi.org/10.1145/1404520.1404535
- Xie et al. 2019, A theory of instruction for introductory programming skills, CSE 29(2-3). https://doi.org/10.1080/08993408.2019.1565235
- Roediger & Karpicke 2006, Test-enhanced learning, Psychological Science 17(3). https://doi.org/10.1111/j.1467-9280.2006.01693.x
- Adesope, Trevisan & Sundararajan 2017, Rethinking the use of tests (meta-analysis), RER. https://doi.org/10.3102/0034654316689306
- Cepeda et al. 2006, Distributed practice in verbal recall tasks, Psych. Bulletin 132(3). https://doi.org/10.1037/0033-2909.132.3.354

**Pictures**

- Mayer 2020, Multimedia Learning (3rd ed.). https://doi.org/10.1017/9781316941355
- Mayer 2024, The past, present, and future of the cognitive theory of multimedia learning, Educ Psychol Rev 36. https://doi.org/10.1007/s10648-023-09842-1
- Noetel et al. 2022, Multimedia design for learning: an overview of reviews with meta-meta-analysis, RER 92(3). https://doi.org/10.3102/00346543211052329
- Ginns 2006, Integrating information: spatial and temporal contiguity, L&I 16(6). https://doi.org/10.1016/j.learninstruc.2006.10.001
- Schroeder & Cenkci 2018, Spatial contiguity and spatial split-attention effects, Educ Psychol Rev 30. https://doi.org/10.1007/s10648-018-9435-9
- Richter, Scheiter & Eitel 2016, Signaling text-picture relations, ERR 17. https://doi.org/10.1016/j.edurev.2015.12.003
- Richter et al. 2018, Signaling and prior knowledge, JEP 110(4). https://doi.org/10.1037/edu0000220
- Harp & Mayer 1998, How seductive details do their damage, JEP 90(3). https://doi.org/10.1037/0022-0663.90.3.414
- Rey 2012, A review of research and a meta-analysis of the seductive detail effect, ERR 7(3). https://doi.org/10.1016/j.edurev.2012.05.003
- Lenzner, Schnotz & Müller 2013, The role of decorative pictures in learning, Instr Sci 41. https://doi.org/10.1007/s11251-012-9256-z
- Adesope & Nesbit 2012, Verbal redundancy in multimedia learning environments, JEP 104(1). https://doi.org/10.1037/a0026147
- Rey et al. 2019, A meta-analysis of the segmenting effect, Educ Psychol Rev 31. https://doi.org/10.1007/s10648-018-9456-4
- Mayer, Mathias & Wetzell 2002, Fostering understanding of multimedia messages through pre-training, JEP: Applied 8(3). https://doi.org/10.1037/1076-898X.8.3.147
- Kalyuga, Chandler & Sweller 1998, Levels of expertise and instructional design, Human Factors 40(1). https://doi.org/10.1518/001872098779480587
- Ainsworth 2006, DeFT, L&I 16(3). https://doi.org/10.1016/j.learninstruc.2006.03.001
- Schnotz & Bannert 2003, Construction and interference in learning from multiple representation, L&I 13(2). https://doi.org/10.1016/S0959-4752(02)00017-8
- Butcher 2006, Learning from text with diagrams, JEP 98(1). https://doi.org/10.1037/0022-0663.98.1.182
- Schmidt-Weigand, Kohnert & Glowalla 2010, A closer look at split visual attention, L&I 20(2). https://doi.org/10.1016/j.learninstruc.2009.02.011
- Renkl & Scheiter 2017, Studying visual displays: how to instructionally support learning, Educ Psychol Rev 29(3). https://doi.org/10.1007/s10648-015-9340-4
- Bisra et al. 2018, Inducing self-explanation: a meta-analysis, Educ Psychol Rev 30(3). https://doi.org/10.1007/s10648-018-9434-x
- Bodemer et al. 2004, The active integration of information during learning, L&I 14(3). https://doi.org/10.1016/j.learninstruc.2004.06.006
- Scanniello et al. 2018, Do software models based on the UML aid in source-code comprehensibility?, EMSE 23(5). https://doi.org/10.1007/s10664-017-9591-4
- Störrle 2014, On the impact of layout quality to understanding UML diagrams: size matters, MODELS. https://doi.org/10.1007/978-3-319-11653-2_32
- Tang et al. 2025, ChartMuseum, NeurIPS. https://arxiv.org/abs/2505.13444
- Pan et al. 2024, FlowLearn, ECAI. https://arxiv.org/abs/2407.05183
- Guan et al. 2024, HallusionBench, CVPR. https://doi.org/10.1109/CVPR52733.2024.01363
- W3C WAI Images Tutorial. https://www.w3.org/WAI/tutorials/images/

**Limits of this evidence.** No controlled trial compares onboarding course
formats for professionals on real repositories; the instructional effects were
measured on students and may shrink for senior developers (expertise
reversal); the LLM onboarding studies are small (8 to 32 people); no study
tests learning from AI-transcribed or AI-redrawn figures. Hence the measured
checks at the end of each phase.

