"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { buildJobs, courseSources, courses, users } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { INGEST_LIMITS, IngestError, ingestFile, pageLinks, readPages, resolveImages } from "@/lib/course/ingest";
import { MAX_PAGES, pageKey } from "@/lib/course/page-key";
import { freeSlug } from "@/lib/course/owner";
import { DuplicateSource, storeSource } from "@/lib/course/store-source";
import {
  CHOSEN_NAME,
  TITLE_MAX,
  checkGoal,
  type GoalLevel,
  type GoalPace,
  type GoalProblem,
} from "@/lib/course/goal-check";
import { matchCourses } from "@/lib/discovery/match";
import { checkAccess, copyRepository } from "@/lib/course/repo/copy";
import { modelState, startModelDownload, type ModelState } from "@/lib/course/repo/ollama";
import { checkBranch, checkSubPath, checkToken, parseRepoUrl, type RepoAddress } from "@/lib/course/repo/url";
import type { CourseCard } from "@/lib/discovery";

/**
 * The learner's goal, turned into a build.
 *
 * The clarifying answers become the builder's `instructions`, not source
 * material. That distinction is the whole point: instructions steer how the
 * curriculum is shaped, sources are the only thing lessons may be written
 * from. Mixing them would let a goal statement become course content, which is
 * exactly the invention the builder prompts refuse.
 *
 * At least one source is required, and the UI says so plainly rather than
 * quietly producing a thin course from a sentence.
 */

export type GoalState = { error: string | null };

const LEVEL = z.enum(["new", "some", "experienced"]);
const PACE = z.enum(["weekend", "weeks", "ongoing"]);

const Input = z.object({
  goal: z.string().min(12).max(5_000),
  /** The creator's title: suggested, edited or their own. Empty asks for one. */
  title: z.string().max(200).optional(),
  level: LEVEL,
  pace: PACE,
  outcome: z.string().max(400).optional(),
  text: z.string().max(2_000_000).optional(),
  textTitle: z.string().max(200).optional(),
  /** Record audio for every chapter once the course is published. */
  narrate: z.literal("on").optional(),
  /** Let the review read official pages online to fill a gap in the sources. */
  webLookup: z.literal("on").optional(),
});

const LEVEL_LINE: Record<z.infer<typeof LEVEL>, string> = {
  new: "The learner is new to this subject. Do not assume prior vocabulary; define terms the first time they appear.",
  some: "The learner has some experience and wants the gaps filled. Move quickly through basics.",
  experienced:
    "The learner is experienced elsewhere and wants this specific material. Skip introductory framing entirely.",
};

const PACE_LINE: Record<z.infer<typeof PACE>, string> = {
  weekend: "Keep it short enough to finish in a weekend. Prefer fewer, denser lessons.",
  weeks: "Aim for a few weeks of steady study.",
  ongoing: "Depth matters more than length. Cover the material thoroughly.",
};

/** The last resort for a title, when the creator left it empty and no
 *  suggestion came back: the start of the goal. */
function workingTitle(goal: string): string {
  const clean = goal.replace(/\s+/g, " ").trim().replace(/^(teach me|help me|i want to)\s+/i, "");
  const short = clean.length > 58 ? `${clean.slice(0, 58).trimEnd()}...` : clean;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

/** What the creator is told when their goal can't be built from. */
const GOAL_PROBLEM: Record<GoalProblem, string> = {
  gibberish: "That doesn't read as a goal yet. Say what you want to learn, in a sentence.",
  no_subject: "Say what you want to learn: a subject, a skill or some material.",
  not_learning: "This makes courses. Tell it what you'd like to learn.",
  declined: "A course can't be built for that goal.",
};

export type GoalVerdict =
  | { usable: true; title: string | null; level: GoalLevel | null; pace: GoalPace | null }
  | { usable: false; message: string }
  /** The check couldn't be made; the creator goes on and the server asks again. */
  | null;

/**
 * Check a goal and name its course (Haiku, a fixed JSON schema). `avoid` is a
 * title the creator wants replaced.
 */
// Checks per creator in a window: each is a paid call. Per server process,
// which is enough for one app server; the build-time check isn't counted.
function limiter(max: number, windowMs: number): (userId: string) => boolean {
  const by = new Map<string, number[]>();
  return (userId) => {
    const now = Date.now();
    const recent = (by.get(userId) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) return false;
    recent.push(now);
    by.set(userId, recent);
    return true;
  };
}
const underCheckLimit = limiter(40, 10 * 60_000);
// Access checks reach a host the creator named; fewer of them.
const underRepoLimit = limiter(30, 10 * 60_000);

export async function reviewGoal(goal: string, avoid?: string): Promise<GoalVerdict> {
  const user = await requireUser();
  const clean = String(goal ?? "").slice(0, 5_000).trim();
  if (clean.length < 12) return { usable: false, message: GOAL_PROBLEM.no_subject };
  // Over the limit, no verdict: the page lets the creator on and the server
  // checks once more when the course is made.
  if (!underCheckLimit(user.id)) return null;
  const check = await checkGoal(clean, avoid ? String(avoid).slice(0, 200) : undefined).catch(() => null);
  if (!check) return null;
  return check.usable
    ? { usable: true, title: check.title, level: check.level, pace: check.pace }
    : { usable: false, message: GOAL_PROBLEM[check.problem ?? "no_subject"] };
}

export type RepoAccess =
  | { access: "public"; name: string; defaultBranch: string | null }
  | { access: "token"; name: string }
  | { access: "error"; why: string };

/**
 * Whether a repository needs a token, asked of its host without one, so the
 * creator isn't asked for a token a public repository doesn't need.
 */
export async function checkRepository(url: string): Promise<RepoAccess> {
  const user = await requireUser();
  const parsed = parseRepoUrl(String(url ?? "").slice(0, 2_000));
  if (!parsed.ok) return { access: "error", why: parsed.why };
  if (!underRepoLimit(user.id)) return { access: "error", why: "Too many checks just now. Try again in a few minutes." };
  const got = await checkAccess(parsed.repo);
  if (got.access === "public") return { access: "public", name: parsed.repo.name, defaultBranch: got.defaultBranch };
  if (got.access === "token") return { access: "token", name: parsed.repo.name };
  return { access: "error", why: `Couldn't reach it: ${got.why}.` };
}

/**
 * Whether the local model that reads repositories is ready. Asking starts the
 * download if Ollama is up and the model isn't there (or a download failed).
 */
export async function codeReaderStatus(): Promise<ModelState> {
  await requireUser();
  const now = await modelState();
  if (now.state === "missing" || now.state === "failed") {
    startModelDownload();
    return modelState();
  }
  return now;
}

/** Close matches already in the catalogue, shown while the goal is typed. */
export async function matchGoal(goal: string): Promise<CourseCard[]> {
  await requireUser();
  const clean = String(goal ?? "").slice(0, 600).trim();
  if (clean.length < 8) return [];
  return matchCourses(clean, 3);
}

export async function createFromGoal(_prev: GoalState, form: FormData): Promise<GoalState> {
  const user = await requireUser();

  const parsed = Input.safeParse({
    goal: form.get("goal"),
    level: form.get("level"),
    pace: form.get("pace"),
    narrate: form.get("narrate") || undefined,
    webLookup: form.get("webLookup") || undefined,
    outcome: form.get("outcome") ?? undefined,
    text: form.get("text") ?? undefined,
    textTitle: form.get("textTitle") ?? undefined,
    title: form.get("title") ?? undefined,
  });
  if (!parsed.success) {
    return { error: "Write your goal in a sentence, then pick a level and a pace." };
  }

  const { goal, level, pace, outcome } = parsed.data;
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const pastedText = (parsed.data.text ?? "").trim();
  // Web pages: up to MAX_PAGES, each once. The page already hides a repeat;
  // this is the check that holds.
  const typed = form
    .getAll("url")
    .filter((u): u is string => typeof u === "string")
    .map((u) => u.trim().slice(0, 2_000))
    .filter(Boolean);
  const urls: string[] = [];
  const twice: string[] = [];
  const bad: string[] = [];
  const keys = new Set<string>();
  for (const u of typed) {
    const key = pageKey(u);
    if (!key) bad.push(u);
    else if (keys.has(key)) twice.push(u);
    else {
      keys.add(key);
      urls.push(u);
    }
  }
  if (urls.length > MAX_PAGES) {
    return { error: `That's ${urls.length} web pages; a course takes up to ${MAX_PAGES}.` };
  }

  // A repository: copied after the response (below), its token held only in
  // memory for that copy.
  let repository: { repo: RepoAddress; branch?: string; subPath?: string; token?: string } | null = null;
  const repoTyped = String(form.get("repoUrl") ?? "").trim().slice(0, 2_000);
  if (repoTyped) {
    const at = parseRepoUrl(repoTyped);
    if (!at.ok) return { error: `Repository: ${at.why}` };
    const branch = checkBranch(String(form.get("repoBranch") ?? ""));
    if (!branch.ok) return { error: `Repository: ${branch.why}` };
    const sub = checkSubPath(String(form.get("repoPath") ?? ""));
    if (!sub.ok) return { error: `Repository: ${sub.why}` };
    const token = checkToken(String(form.get("repoToken") ?? ""));
    if (!token.ok) return { error: `Repository: ${token.why}` };
    if (token.token && form.get("repoAck") !== "on") {
      return { error: "Repository: confirm that this code may be analysed with Claude under your licence." };
    }
    const reader = await modelState();
    if (reader.state !== "ready") {
      return {
        error:
          reader.state === "downloading"
            ? "Repository: the code reader is still downloading. Try again when it's ready."
            : "Repository: the code reader isn't available on this server yet.",
      };
    }
    repository = { repo: at.repo, branch: branch.branch, subPath: sub.subPath, token: token.token };
  }

  if (pastedText.length < 20 && urls.length === 0 && files.length === 0 && !repository) {
    if (bad.length) return { error: `"${bad[0]!.slice(0, 80)}" isn't a whole web address. Start it with https://.` };
    return {
      error:
        "Add at least one source. The course only learns from what you give it.",
    };
  }

  // The goal is checked here too: the page's check is the creator's browser's
  // word. A check that can't be made lets the goal through.
  const check = await checkGoal(goal).catch(() => null);
  if (check && !check.usable) return { error: GOAL_PROBLEM[check.problem ?? "no_subject"] };

  // The creator's title as typed (spaces tidied: cleaning is for the model's
  // titles); else the check's. With neither, the start of the goal stands in
  // and the plan's name replaces it when the build publishes.
  const own = (parsed.data.title ?? "").replace(/\s+/g, " ").trim().slice(0, TITLE_MAX).trim();
  const chosen = own || check?.title || "";
  const title = chosen || workingTitle(goal);
  const slug = await freeSlug(title);
  if (!slug) return { error: "That name is taken. Try rewording your goal." };

  if (user.role === "learner") {
    await db.update(users).set({ role: "creator" }).where(eq(users.id, user.id));
  }

  const [course] = await db
    .insert(courses)
    .values({
      slug,
      name: title,
      description: goal.slice(0, 600),
      difficulty: level === "new" ? "beginner" : level === "some" ? "intermediate" : "advanced",
      creatorId: user.id,
      published: false,
    })
    .returning();
  if (!course) return { error: "Couldn't start that course. Try again." };

  // Sources. Every failure is reported rather than swallowed, because a build
  // that runs on half the material a learner supplied is worse than one that
  // refuses to start.
  const problems: string[] = bad.map((u) => `${u.slice(0, 80)}: not a whole web address (start it with https://)`);
  let stored = 0;
  // One budget for reading pages, typed and linked, so the request ends in
  // reasonable time; what the typed pages leave goes to the linked ones.
  const readBy = Date.now() + 150_000;
  // Where each stored page landed after redirects: a page reached twice is
  // kept once, and the copy kept is one that was actually read.
  const landedAt = new Set<string>();
  // Pictures linked from a source that couldn't be fetched.
  const unreached: string[] = [];
  const countUnreached = (name: string, n: number | undefined) => {
    if (n) unreached.push(`${name} (${n})`);
  };
  // Pages the notes and markdown files link to, read after the rest; a page
  // already read as a source is not read again.
  const links: string[] = [];
  const seen = new Set<string>(keys);
  const notes: string[] = [];

  if (pastedText.length >= 20) {
    // Pasted markdown brings its pictures, like an uploaded file.
    const pasted = await resolveImages(pastedText, null);
    await storeSource(course, {
      title: (parsed.data.textTitle ?? "Pasted notes").slice(0, 200) || "Pasted notes",
      text: pasted.text,
      type: "text",
      images: pasted.images,
    });
    stored++;
    countUnreached("pasted notes", pasted.unreached);
    links.push(...pageLinks(pastedText));
  }

  if (urls.length) {
    const read = await readPages(urls, { limit: MAX_PAGES, deadlineMs: Math.min(120_000, readBy - Date.now()) });
    for (const { url: page, page: got } of read.pages) {
      const landed = pageKey(got.finalUrl) ?? pageKey(page);
      // Two addresses that redirect to one page are one source.
      if (landed && landedAt.has(landed)) {
        twice.push(page);
        continue;
      }
      try {
        await storeSource(course, {
          title: `${got.title} (${new URL(got.finalUrl).hostname})`.slice(0, 200),
          text: got.text,
          type: got.type,
          images: got.images,
        });
        stored++;
        if (landed) {
          landedAt.add(landed);
          seen.add(landed);
        }
        countUnreached(shortUrl(page), got.unreached);
      } catch (err) {
        problems.push(`${shortUrl(page)}: ${err instanceof DuplicateSource ? err.message : "couldn't be saved"}`);
      }
    }
    for (const { url: page, why } of read.skipped) problems.push(`${shortUrl(page)}: ${why}`);
    if (read.notRead) problems.push(`${read.notRead} page(s) not read in time`);
  }
  if (twice.length) notes.push(`pages entered twice, read once: ${twice.map(shortUrl).join(", ")}`);

  for (const file of files) {
    try {
      const ingested = await ingestFile(file);
      await storeSource(course, {
        title: ingested.title,
        text: ingested.text,
        type: ingested.type,
        images: ingested.images,
      });
      stored++;
      countUnreached(file.name, ingested.unreached);
      if (/\.(md|markdown)$/i.test(file.name)) links.push(...pageLinks(ingested.text));
    } catch (err) {
      const why =
        err instanceof DuplicateSource
          ? err.message
          : err instanceof IngestError
            ? err.message
            : "couldn't be read";
      problems.push(`${file.name}: ${why}`);
    }
  }

  // One level deep: what the linked pages link to is not followed.
  // Each linked page once, however it's spelt, and none already read.
  const linked: string[] = [];
  for (const l of links) {
    const key = pageKey(l);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    linked.push(l);
  }
  const left = readBy - Date.now();
  if (linked.length && left < 5_000) {
    notes.push(`linked pages: none read, out of time (${linked.length} found)`);
  } else if (linked.length) {
    const read = await readPages(linked, { deadlineMs: Math.min(INGEST_LIMITS.linkedPagesMs, left) });
    let added = 0;
    for (const { url: link, page } of read.pages) {
      const landed = pageKey(page.finalUrl);
      if (landed && landedAt.has(landed)) {
        read.skipped.push({ url: link, why: "same page as another source" });
        continue;
      }
      try {
        await storeSource(course, {
          title: `${page.title} (${new URL(page.finalUrl).hostname})`.slice(0, 200),
          text: page.text,
          type: page.type,
          images: page.images,
        });
        added++;
        stored++;
        if (landed) landedAt.add(landed);
        countUnreached(shortUrl(link), page.unreached);
      } catch (err) {
        read.skipped.push({ url: link, why: err instanceof DuplicateSource ? err.message : "couldn't be saved" });
      }
    }
    notes.push(`linked pages: ${added} of ${linked.length} read`);
    for (const { url: link, why } of read.skipped) notes.push(`linked page skipped: ${shortUrl(link)} (${why})`);
    if (read.notRead) {
      notes.push(`linked pages: ${read.notRead} not read (at most ${INGEST_LIMITS.maxLinkedPages}, within the time left)`);
    }
  }
  if (unreached.length) notes.push(`pictures that couldn't be fetched: ${unreached.join(", ")}`);

  // The repository's row now, its commit once the copy lands. The address is
  // stored; the token never is.
  let repoSourceId: string | null = null;
  if (repository) {
    const { repo, branch, subPath } = repository;
    const [row] = await db
      .insert(courseSources)
      .values({
        courseId: course.id,
        type: "git",
        uri: repo.url,
        title: `${repo.name}${branch ? ` (${branch})` : ""}${subPath ? `, ${subPath}/` : ""}`.slice(0, 255),
        detail: { branch, subPath },
      })
      .returning({ id: courseSources.id });
    if (row) {
      repoSourceId = row.id;
      stored++;
    }
  }

  if (stored === 0) {
    // Nothing usable landed. Remove the empty shell rather than leaving a
    // sourceless course behind.
    await db.delete(courses).where(eq(courses.id, course.id));
    return { error: problems.join(" ") || "We couldn't read any of those sources." };
  }

  const instructions = [
    chosen ? `The course is called "${title}". ${CHOSEN_NAME}` : null,
    `The learner asked for this: "${goal}"`,
    outcome ? `They said success looks like: "${outcome}"` : null,
    LEVEL_LINE[level],
    PACE_LINE[pace],
    "Shape the curriculum around that goal. Use only the supplied sources for content.",
  ]
    .filter(Boolean)
    .join("\n");

  // What did not make it is said on the build page, in the build's log, as
  // notes the builder keeps ahead of its own lines. Before this, a source that
  // failed beside one that worked was dropped without a word.
  const said = [...problems.map((p) => `source skipped: ${p}`), ...notes].map((l) => `note: ${l}`);
  const [job] = await db
    .insert(buildJobs)
    .values({
      courseId: course.id,
      requestedBy: user.id,
      // A repository is copied first; the copy queues the job.
      status: repository && repoSourceId ? "fetching" : "queued",
      instructions: instructions.slice(0, 8_000),
      narrate: parsed.data.narrate === "on",
      webLookup: parsed.data.webLookup === "on",
      log: said.length ? said.join("\n") : null,
    })
    .returning({ id: buildJobs.id });

  if (repository && repoSourceId && job) {
    const copy = { courseId: course.id, jobId: job.id, sourceId: repoSourceId, ...repository };
    // Runs after the redirect is sent; the closure is the only place the
    // token lives.
    after(() => copyRepository(copy));
  }

  revalidatePath("/dashboard");
  redirect(`/build/${course.id}`);
}

function shortUrl(raw: string): string {
  let s = raw;
  try {
    const u = new URL(raw);
    s = u.hostname + u.pathname.replace(/\/$/, "");
  } catch {
    /* shown as typed */
  }
  return s.length > 80 ? `${s.slice(0, 77)}...` : s;
}
