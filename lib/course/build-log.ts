/**
 * Reading the builder's log.
 *
 * The builder already narrates what it is doing, one line at a time, into
 * `build_jobs.log`. That is the only honest source of progress there is, so the
 * generation screen parses it rather than animating a percentage that nothing
 * behind it could justify.
 *
 * Lines the builder emits today:
 *
 *   read 3 of 3 registered source(s)
 *   planning from 3 source(s)
 *   plan: "Row-Level Security" - 4 phase(s), 12 lesson(s)
 *   writing 12 lesson(s), 4 at a time
 *     [1/12] What RLS actually enforces
 *   review: 12 lesson(s), 3 at a time, up to 2 exchange(s) each
 *     review lesson 3: 2 finding(s); 2 fixed, 0 upheld, 0 unresolved; revised
 *   review: passed; 20 finding(s), 19 fixed, 1 upheld, 0 unresolved, 0 unreviewed
 *     widget for lesson 4: "Order the checks" after "Why it matters"
 *   pictures: 2 shown in lessons
 *   checkpoints: writing 4, 2 at a time
 *   exercises: 3 proved, 1 repaired, 0 dropped
 *   figures: 3 suggested, pass off (BUILDER_FIGURES=0)
 *   publishing v1.0.0
 *   done in 167s
 *   FAILED: <message>
 *
 * And from the app, before the builder starts:
 *
 *   note: repository copied: owner/repo at main, commit 1a2b3c4d5e, 812 files
 *
 * Anything unrecognised is ignored rather than guessed at, and a stage only
 * advances on a line that actually appeared. The review and the finishing
 * passes can be switched off; a stage the builder went past without a word
 * about it is left out rather than shown as done.
 */

/**
 * Where a build's review stands now: each lesson counted from its latest
 * review, so a finding a later review settled no longer shows as open.
 */
export interface ReviewStanding {
  findings: number;
  /** Fixed, or proved wrong by the author with quotes the host found. */
  settled: number;
  unresolved: number;
}

/** One line for a review's result. */
export function describeReview(r: ReviewStanding): string {
  if (r.findings === 0) return "No findings";
  const n = `${r.findings} finding${r.findings === 1 ? "" : "s"}`;
  return r.unresolved === 0 ? `${n}, all settled` : `${r.settled} of ${n} settled, ${r.unresolved} unresolved`;
}

export type StageId = "read" | "plan" | "write" | "review" | "finish" | "publish" | "ready";

export type BuildStatus = "fetching" | "queued" | "running" | "succeeded" | "failed";

export type StageState = "pending" | "active" | "done" | "failed";

export interface Stage {
  id: StageId;
  title: string;
  /** Filled in from the log when the builder says something concrete. */
  detail?: string;
  state: StageState;
  /** Present only for stages that genuinely count something. */
  count?: { done: number; total: number };
}

export interface BuildProgress {
  stages: Stage[];
  /** Titles of lessons already written, in the order they landed. */
  written: string[];
  sourcesRead: number | null;
  planName: string | null;
  phases: number | null;
  lessons: number | null;
  version: string | null;
  failure: string | null;
  /** Elapsed seconds, only once the builder has reported it. */
  seconds: number | null;
}

const TITLES: Record<StageId, string> = {
  read: "Reading your sources",
  plan: "Planning the lessons",
  write: "Writing the lessons",
  review: "Reviewing the lessons",
  finish: "Adding checks and figures",
  publish: "Freezing this version",
  ready: "Ready to teach",
};

const ORDER: StageId[] = ["read", "plan", "write", "review", "finish", "publish", "ready"];

/** Stages a build may skip: shown only once the log mentions them. */
const OPTIONAL: StageId[] = ["review", "finish"];

/**
 * Lines from the passes after the review: checks (widgets), pictures placed
 * in lessons, checkpoint quizzes, proved exercises and figures. "pictures:"
 * alone is not one of them, because pictures are also read before planning.
 */
const FINISHING =
  /^(widgets?\b|pictures: \d+ shown in lessons|checkpoints?\b|exercises:|figures?\b)/i;

export function parseBuildLog(
  log: string | null,
  status: BuildStatus,
  /** For a finished build: its review as it stands now, which outranks the log's. */
  opts: { review?: ReviewStanding | null } = {},
): BuildProgress {
  const lines = (log ?? "").split("\n");

  let sourcesRead: number | null = null;
  let planName: string | null = null;
  let phases: number | null = null;
  let lessons: number | null = null;
  let version: string | null = null;
  let failure: string | null = null;
  let seconds: number | null = null;
  let writeTotal: number | null = null;
  let readDetail: string | null = null;
  let reviewTotal: number | null = null;
  let reviewed = 0;
  let reviewDetail: string | null = null;
  const written: string[] = [];
  const seen = new Set<StageId>();

  let reached: StageId | null = null;
  const reach = (id: StageId) => {
    seen.add(id);
    if (reached === null || ORDER.indexOf(id) > ORDER.indexOf(reached)) reached = id;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    let m: RegExpMatchArray | null;

    // A repository: the local model reads the code before planning starts.
    if ((m = line.match(/^turn (\d+):/i))) {
      readDetail = `Reading the code: turn ${m[1]}`;
      reach("read");
      continue;
    }
    if ((m = line.match(/^fact sheet: (\d+) checked facts/i))) {
      readDetail = `${m[1]} checked facts about the code`;
      reach("read");
      continue;
    }
    if ((m = line.match(/^read (\d+) of (\d+) registered source/i))) {
      sourcesRead = Number(m[1]);
      reach("read");
      continue;
    }
    if (/^planning from/i.test(line)) {
      reach("plan");
      continue;
    }
    // The builder writes an em dash here; accept either so a change to that
    // string does not silently break the parse.
    if ((m = line.match(/^plan:\s*"(.+)"\s*[-–—]\s*(\d+) phase\(s\),\s*(\d+) lesson/i))) {
      planName = m[1] ?? null;
      phases = Number(m[2]);
      lessons = Number(m[3]);
      reach("plan");
      continue;
    }
    if ((m = line.match(/^writing (\d+) lesson/i))) {
      writeTotal = Number(m[1]);
      reach("write");
      continue;
    }
    if ((m = line.match(/^\[(\d+)\/(\d+)\]\s*(.+)$/))) {
      writeTotal = Number(m[2]);
      if (m[3]) written.push(m[3]);
      reach("write");
      continue;
    }
    if ((m = line.match(/^review: (\d+) lesson/i))) {
      reviewTotal = Number(m[1]);
      reach("review");
      continue;
    }
    if (/^review lesson \S+:/i.test(line)) {
      reviewed++;
      reach("review");
      continue;
    }
    // The review's last line: it is over, and the builder moves on to the
    // finishing passes, which say nothing until their first result.
    if ((m = line.match(/^review: (?:passed|needs attention); (\d+) finding\(s\), (\d+) fixed, (\d+) upheld, (\d+) unresolved/i))) {
      const [, found, fixed, upheld, unresolved] = m.map(Number);
      reviewDetail = describeReview({ findings: found!, settled: fixed! + upheld!, unresolved: unresolved! });
      seen.add("review");
      reach("finish");
      continue;
    }
    if (FINISHING.test(line)) {
      reach("finish");
      continue;
    }
    if ((m = line.match(/^publishing v?(\S+)/i))) {
      version = m[1] ?? null;
      reach("publish");
      continue;
    }
    if ((m = line.match(/^done in (\d+)s/i))) {
      seconds = Number(m[1]);
      reach("ready");
      continue;
    }
    if ((m = line.match(/^FAILED:\s*(.*)$/))) {
      failure = m[1]?.trim() || "The build failed.";
      continue;
    }
  }

  if (status === "succeeded") reach("ready");
  if (status === "succeeded" && opts.review) {
    reviewDetail = describeReview(opts.review);
    seen.add("review");
  }
  if (status === "failed" && !failure) failure = "The build failed.";

  const total = writeTotal ?? lessons;
  const highest: StageId | null = reached;

  const past = (id: StageId) =>
    status === "succeeded" || (highest !== null && ORDER.indexOf(highest) > ORDER.indexOf(id));
  const shown = ORDER.filter((id) => !OPTIONAL.includes(id) || seen.has(id) || !past(id));

  const stages: Stage[] = shown.map((id) => {
    let state: StageState = "pending";
    if (highest !== null) {
      const here = ORDER.indexOf(id);
      const at = ORDER.indexOf(highest);
      state = here < at ? "done" : here === at ? "active" : "pending";
    }
    if (status === "succeeded") state = "done";
    // A failed build stops where it stopped: that stage is marked failed, and
    // nothing after it is shown as merely waiting, because it never happened.
    if (status === "failed" && state === "active") state = "failed";

    const stage: Stage = { id, title: TITLES[id], state };

    if (id === "read" && sourcesRead !== null) {
      stage.detail = `${sourcesRead} source${sourcesRead === 1 ? "" : "s"} read`;
    }
    if (id === "read" && readDetail) stage.detail = readDetail;
    if (id === "plan" && phases !== null && lessons !== null) {
      stage.detail = `${lessons} lessons across ${phases} phase${phases === 1 ? "" : "s"}`;
    }
    if (id === "write" && total) {
      stage.count = { done: written.length, total };
    }
    if (id === "review" && reviewDetail) stage.detail = reviewDetail;
    else if (id === "review" && reviewTotal) {
      stage.count = { done: reviewed, total: reviewTotal };
    }
    if (id === "publish" && version) stage.detail = `v${version}`;
    if (id === "ready" && seconds !== null) {
      stage.detail = seconds >= 60
        ? `Built in ${Math.floor(seconds / 60)}m ${seconds % 60}s`
        : `Built in ${seconds}s`;
    }

    return stage;
  });

  // Nothing has been logged yet: the job is sitting in the queue, or the
  // app is still copying the repository.
  if (highest === null && (status === "queued" || status === "fetching")) {
    const first = stages[0];
    if (first) {
      first.state = status === "fetching" ? "active" : "pending";
      first.detail = status === "fetching" ? "Copying the repository" : "Waiting for the builder";
    }
  }

  return {
    stages,
    written,
    sourcesRead,
    planName,
    phases,
    lessons,
    version,
    failure,
    seconds,
  };
}

/** Headline for the composition stage. One honest sentence per phase. */
export function headlineFor(p: BuildProgress, status: string): string {
  if (status === "failed") return "The build stopped";
  if (status === "fetching") return "Copying the repository";
  if (status === "succeeded") return p.planName ?? "Your course is ready";
  const active = p.stages.find((s) => s.state === "active");
  switch (active?.id) {
    case "read":
      return "Reading your sources";
    case "plan":
      return p.planName ? `Shaping "${p.planName}"` : "Planning the course";
    case "write":
      return p.stages.find((s) => s.id === "write")?.count
        ? "Writing the lessons"
        : "Starting on the lessons";
    case "review":
      return "Reviewing the lessons";
    case "finish":
      return "Adding checks and figures";
    case "publish":
      return "Freezing this version";
    default:
      return "Waiting for the builder";
  }
}
