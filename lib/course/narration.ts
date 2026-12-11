/**
 * Lesson narration: the course's teacher talking the learner through each
 * lesson, recorded at build time, never live.
 *
 * Two steps, because a lesson written to be read is not a script written to
 * be heard:
 *
 *   1. SCRIPT — the model writes what a teacher would say over the lesson on
 *      screen: what it gives you, each part in turn, code explained in words
 *      rather than read out symbol by symbol, and one line to close. Each
 *      segment names the block of the lesson it talks about, so the reader
 *      can mark that block while it plays. `--plain` skips the model and
 *      reads the lesson's own prose instead (no cost; code goes unexplained).
 *   2. VOICE — narration/render.py reads the script with Chatterbox
 *      Multilingual V3, an open model run locally on the builder's GPU (CPU
 *      works, about six times slower than real time). The model loads once per
 *      run and records every lesson in turn.
 *
 * Builder process only. The web app serves the files; it never runs a model.
 */
import { spawn } from "node:child_process";
import { constants, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import type Anthropic from "@anthropic-ai/sdk";
import type { NarrationEvent } from "./audio-jobs";
import { lessonBlocks, type LessonBlock } from "./narration-blocks";
import { narrationHash } from "./snapshot";
import { INJECTION_NOTICE } from "./source-prompt";
import { callTool, mapLimit } from "./tool-call";
import type { Lesson, Narration } from "./types";

export const NARRATION_MODEL =
  process.env.BUILDER_NARRATION_MODEL ?? process.env.BUILDER_WRITE_MODEL ?? "claude-opus-5-5";
export const NARRATION_VOICE = "chatterbox-multilingual-v3/builtin";

const SCRIPT_CONCURRENCY = 4;
/** A code block longer than this reaches the script writer cut short. */
const BLOCK_CHARS = 2_500;

/**
 * How each tone is read. Chatterbox's `exaggeration` is how much feeling goes
 * into the delivery; a lower `cfgWeight` slows it again, which keeps a livelier
 * read from rushing (the model's own advice). Kept close to its defaults
 * (0.5 and 0.5): a teacher, not a radio advert.
 */
export const TONES = {
  calm: { exaggeration: 0.45, cfgWeight: 0.5 },
  warm: { exaggeration: 0.6, cfgWeight: 0.45 },
  bright: { exaggeration: 0.7, cfgWeight: 0.4 },
} as const;
export type Tone = keyof typeof TONES;

/**
 * How fast the voice reads. Chatterbox's built-in voice runs at about 230 words
 * a minute and its own settings barely move that (228-236 in the 8 Dec test),
 * so the renderer slows it after recording: the pauses it already leaves get
 * longer (sentence breaks by `longPause`, commas by `shortPause`), then the
 * whole piece is stretched to `speed` without changing pitch. Picked by ear
 * from seven variants; about 200 words a minute on the test passage.
 */
export const PACE = { speed: 0.9, longPause: 0.3, shortPause: 0.1 } as const;

export interface ScriptSegment {
  block: number;
  tone: Tone;
  text: string;
}

// --- Availability -----------------------------------------------------------

const RENDERER = path.resolve(/*turbopackIgnore: true*/ process.env.NARRATION_RENDERER ?? "narration/render.py");

/** Null when narration can be recorded here, or the reason it cannot. */
export async function narrationAvailable(): Promise<string | null> {
  const python = process.env.NARRATION_PYTHON;
  if (!python) return "NARRATION_PYTHON is not set (run narration/setup.sh)";
  try {
    await fs.access(python, constants.X_OK);
  } catch {
    return `NARRATION_PYTHON is not executable: ${python}`;
  }
  try {
    await fs.access(RENDERER, constants.R_OK);
  } catch {
    return `the renderer is missing: ${RENDERER}`;
  }
  return null;
}

// --- Script -----------------------------------------------------------------

const SCRIPT_TOOL: Anthropic.Tool = {
  name: "submit_narration",
  description: "The voice-over script for one lesson, in the order it is spoken.",
  input_schema: {
    type: "object",
    properties: {
      segments: {
        type: "array",
        items: {
          type: "object",
          properties: {
            block: { type: "integer", description: "Number of the lesson block this segment talks about." },
            tone: { type: "string", enum: ["calm", "warm", "bright"] },
            text: { type: "string", description: "What is said: plain spoken English, one to three sentences." },
          },
          required: ["block", "tone", "text"],
          additionalProperties: false,
        },
      },
    },
    required: ["segments"],
    additionalProperties: false,
  },
};

/** How long a lesson's script should be: about two thirds of its prose, within bounds. */
export function scriptBudget(blocks: LessonBlock[]): { target: number; max: number } {
  const words = blocks
    .filter((b) => b.kind !== "code" && b.kind !== "table")
    .reduce((n, b) => n + b.text.split(/\s+/).filter(Boolean).length, 0);
  const code = blocks.filter((b) => b.kind === "code").length;
  const target = Math.min(700, Math.max(120, Math.round(words * 0.6 + code * 35)));
  return { target, max: Math.round(target * 1.3) };
}

export async function writeScript(input: {
  courseName: string;
  audience: string;
  lesson: Lesson;
  instructions: string | null;
}): Promise<ScriptSegment[]> {
  const { lesson } = input;
  const blocks = lessonBlocks(lesson.content, lesson.title);
  if (blocks.length === 0) throw new Error(`lesson ${lesson.id} has no body to narrate`);
  const { target, max } = scriptBudget(blocks);

  const out = await callTool({
    model: NARRATION_MODEL,
    // Thinking counts against this too.
    maxTokens: 16_000,
    tool: SCRIPT_TOOL,
    system: [
      `You are the teacher of "${input.courseName}", recording the voice-over for one lesson.`,
      `The learner reads the lesson on screen while you talk. Audience: ${input.audience || "developers"}.`,
      "",
      "How to talk:",
      "- Spoken English. Short sentences, contractions, plain words. Warm and direct, like a good teacher",
      "  sitting next to them. No hype, no filler, no 'in this lesson we will explore'.",
      "- Open with one or two sentences on what this lesson gives them. Close with one short line that",
      "  sends them on: what to try, or what comes next.",
      "- Go through the lesson in order. Do not read it out word for word: say what matters in your own",
      "  words, and point at what is on screen ('in the first example', 'look at the last line').",
      "- Code: say what it does and why. Never read it symbol by symbol. Say names as words ('count dot",
      "  set', 'the computed function'). No brackets, backticks, URLs or file paths.",
      "- Skip what adds nothing when heard (import lines, option tables, long lists): mention it in a",
      "  sentence and leave it to the eye.",
      "- Plain text only: no markdown, lists, headings, emoji or stage directions.",
      "- Each segment is one to three sentences about ONE block, and gives that block's number. Keep the",
      "  blocks in order: you may skip blocks, never go back.",
      "- Lesson blocks: a callout is an aside (say it as one: 'a quick tip'); cards, steps and a recap",
      "  are read as their points, never their markup; tabs hold alternative code, so point at them",
      "  ('flip between the two tabs'); a widget block is something to try, so invite them to try it",
      "  in one sentence or skip it; a figure block is a picture on screen, its text the caption:",
      "  tell them what to look at in it ('look at the diagram: the API only talks to the queue').",
      "- Tone per segment: calm for explaining (most of it), warm for reassurance and encouragement,",
      "  bright for a satisfying result or the closing line.",
      `- About ${target} words in all, never more than ${max}.`,
      "- Only what the lesson says. Add no facts, APIs or advice it does not contain.",
      "",
      INJECTION_NOTICE.replaceAll("<source> blocks", "the lesson blocks"),
    ].join("\n"),
    prompt:
      `Lesson ${lesson.id}: ${lesson.title}\n` +
      (lesson.objectives.length ? `Objectives:\n${lesson.objectives.map((o) => `- ${o}`).join("\n")}\n` : "") +
      (input.instructions ? `\nCreator's guidance: ${input.instructions}\n` : "") +
      `\nThe lesson, block by block:\n\n` +
      blocks
        .map((b) => {
          const body = b.text.length > BLOCK_CHARS ? `${b.text.slice(0, BLOCK_CHARS)}\n…[cut]` : b.text;
          // A picture is known by its checked description, not by looking.
          const id = b.kind === "figure" ? /^:::[ \t]*figure[ \t]+(\S+)/.exec(b.text)?.[1] : undefined;
          const seen = id ? lesson.images?.find((img) => img.id === id)?.description : undefined;
          return `[${b.index}] ${b.kind}\n${body}${seen ? `\nWhat the picture shows: ${seen}` : ""}`;
        })
        .join("\n\n"),
  });

  return normalizeScript(out.segments, blocks.length, max);
}

/**
 * Turn the model's segments into something safe to read aloud and to point
 * with. A tool call guarantees the tool was called, not that its arguments
 * hold: block numbers can be out of range or out of order, and text can carry
 * markdown the voice would read as symbols.
 */
export function normalizeScript(raw: unknown, blockCount: number, maxWords: number): ScriptSegment[] {
  if (!Array.isArray(raw)) throw new Error("the script has no segments");
  const out: ScriptSegment[] = [];
  let last = 0;
  let words = 0;
  const limit = Math.round(maxWords * 1.15);
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { block, tone, text } = item as Record<string, unknown>;
    const clean = speakable(typeof text === "string" ? text : "");
    if (!clean) continue;
    const n = Number.isInteger(block) ? (block as number) : last;
    // Out of order is pulled forward to the block already reached: the words
    // stay, and the highlight never jumps backwards.
    const at = Math.min(Math.max(n, last, 0), Math.max(0, blockCount - 1));
    const count = clean.split(/\s+/).length;
    if (words + count > limit && out.length > 0) break;
    words += count;
    last = at;
    out.push({ block: at, tone: tone === "warm" || tone === "bright" ? tone : "calm", text: clean.slice(0, 900) });
  }
  if (out.length === 0) throw new Error("the script came back empty");
  return out;
}

/** Strip what a voice would read as symbols: markdown, code ticks, links. */
export function speakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/(\*\*|__|\*|_|~~)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/[*#`<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The lesson's own words, for a recording without the model: headings,
 * paragraphs, list items and quotes, read as written. Code and tables are
 * skipped, so a code-heavy lesson comes out thin. For trying the voice, not
 * for a course.
 */
export function plainScript(lesson: Lesson): ScriptSegment[] {
  const out: ScriptSegment[] = [];
  for (const b of lessonBlocks(lesson.content, lesson.title)) {
    if (["code", "table", "rule", "html", "widget", "tabs"].includes(b.kind)) continue;
    // A list is read item by item, each one its own sentence.
    let text =
      b.kind === "list"
        ? b.text
            .split(/\n(?=\s*(?:[-*+]|\d+[.)])\s)/)
            .map(speakable)
            .filter(Boolean)
            .map((item) => (/[.!?]$/.test(item) ? item : `${item}.`))
            .join(" ")
        : speakable(b.text.replace(/^:::[^\n]*$/gm, "").replace(/^ {0,3}> ?\[![A-Za-z]+\][^\n]*$/gm, ""));
    if (!text) continue;
    if (b.kind === "heading" && !/[.!?]$/.test(text)) text += ".";
    out.push({ block: b.index, tone: "calm", text });
  }
  if (out.length === 0) throw new Error(`lesson ${lesson.id} has no prose to read`);
  return out;
}

// --- Voice ------------------------------------------------------------------

interface RenderEvent {
  event: "ready" | "progress" | "lesson" | "error" | "done";
  lesson?: number;
  device?: string;
  loadS?: number;
  done?: number;
  of?: number;
  file?: string;
  durationS?: number;
  segments?: [number, number][];
  renderS?: number;
  message?: string;
}

const PAUSE_AFTER: Record<string, number> = { heading: 0.55, paragraph: 0.4 };

/**
 * Read every script aloud in one run of the renderer and return each lesson's
 * narration, audio included. A lesson that fails is logged and left out; the
 * rest still arrive.
 */
export async function recordNarration(input: {
  jobs: { lesson: Lesson; script: ScriptSegment[] }[];
  log: (line: string) => void;
  on?: (event: NarrationEvent) => void;
}): Promise<Map<number, Narration>> {
  const { jobs, log } = input;
  const on = input.on ?? (() => {});
  const result = new Map<number, Narration>();
  if (jobs.length === 0) return result;
  const python = process.env.NARRATION_PYTHON;
  if (!python) throw new Error("NARRATION_PYTHON is not set");

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "narration-"));
  const kinds = new Map(jobs.map(({ lesson }) => [lesson.id, lessonBlocks(lesson.content, lesson.title).map((b) => b.kind)]));
  const job = {
    outDir: dir,
    language: "en",
    seed: 1234,
    device: process.env.NARRATION_DEVICE ?? "auto",
    pace: PACE,
    lessons: jobs.map(({ lesson, script }) => ({
      id: lesson.id,
      segments: script.map((s, i) => {
        const nextBlock = script[i + 1]?.block;
        // A longer breath where the talk moves on to the next block.
        const moving = nextBlock !== undefined && nextBlock !== s.block;
        return {
          text: s.text,
          ...TONES[s.tone],
          pauseAfter: moving ? (PAUSE_AFTER[kinds.get(lesson.id)?.[s.block] ?? ""] ?? 0.45) : 0.25,
        };
      }),
    })),
  };

  const env: NodeJS.ProcessEnv = { ...process.env, PYTHONUNBUFFERED: "1" };
  if (process.env.NARRATION_HF_HOME) env.HF_HOME = process.env.NARRATION_HF_HOME;
  const child = spawn(python, [RENDERER], { env, stdio: ["pipe", "pipe", "pipe"] });
  const stderr: string[] = [];
  readline.createInterface({ input: child.stderr }).on("line", (line) => {
    stderr.push(line);
    if (stderr.length > 40) stderr.shift();
  });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  child.stdin.end(JSON.stringify(job));

  const byId = new Map(jobs.map((j) => [j.lesson.id, j]));
  const announced = new Set<number>();
  let finished = false;
  try {
    for await (const line of readline.createInterface({ input: child.stdout })) {
      let e: RenderEvent;
      try {
        e = JSON.parse(line) as RenderEvent;
      } catch {
        continue;
      }
      if (e.event === "ready") {
        log(`narration: voice loaded on ${e.device} in ${Math.round(e.loadS ?? 0)}s`);
        on({ type: "voice" });
      } else if (e.event === "progress" && e.lesson !== undefined) {
        if (!announced.has(e.lesson)) {
          announced.add(e.lesson);
          log(`narration: recording lesson ${e.lesson} (${e.of} segments)`);
        }
        on({ type: "segment", lesson: e.lesson, done: e.done ?? 0, of: e.of ?? 0 });
      } else if (e.event === "error") {
        log(`narration: lesson ${e.lesson} failed: ${e.message}`);
        if (e.lesson !== undefined) on({ type: "lesson-failed", lesson: e.lesson, error: "The voice couldn't read this lesson." });
      } else if (e.event === "lesson" && e.lesson !== undefined && e.file && e.segments) {
        const entry = byId.get(e.lesson);
        if (!entry || e.segments.length !== entry.script.length) {
          log(`narration: lesson ${e.lesson} came back with ${e.segments.length} segment timings; dropped`);
          on({ type: "lesson-failed", lesson: e.lesson, error: "The recording came back out of step with the script." });
          continue;
        }
        const audio = new Uint8Array(await fs.readFile(path.join(dir, path.basename(e.file))));
        result.set(e.lesson, {
          file: `${e.lesson}.mp3`,
          durationS: e.durationS ?? 0,
          voice: NARRATION_VOICE,
          contentHash: narrationHash(entry.lesson.content),
          segments: entry.script.map((s, i) => ({
            block: s.block,
            start: e.segments![i]![0],
            end: e.segments![i]![1],
            text: s.text,
          })),
          audio,
        });
        log(
          `narration: lesson ${e.lesson}: ${clock(e.durationS ?? 0)} of audio in ${clock(e.renderS ?? 0)}, ` +
            `${Math.round(audio.byteLength / 1024)} KB`,
        );
        on({ type: "lesson", lesson: e.lesson });
      } else if (e.event === "done") {
        finished = true;
      }
    }
    const code = await exited;
    if (!finished) {
      throw new Error(`the narration renderer stopped (exit ${code}): ${stderr.slice(-8).join(" | ")}`);
    }
  } finally {
    if (child.exitCode === null) child.kill();
    await fs.rm(dir, { recursive: true, force: true });
  }
  return result;
}

function clock(seconds: number): string {
  const s = Math.round(seconds);
  return s >= 60 ? `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s` : `${s}s`;
}

// --- The pass ---------------------------------------------------------------

/**
 * Script and record narration for the given lessons, and attach it to them.
 * Returns how many lessons came out narrated. Never throws for one lesson:
 * a lesson without narration is a lesson that still works.
 */
export async function narrateLessons(input: {
  courseName: string;
  audience: string;
  lessons: Lesson[];
  instructions: string | null;
  /** Read the lesson's own prose instead of a written script: no model call. */
  plain?: boolean;
  log: (line: string) => void;
  /** Progress, for a page to show while it runs. */
  on?: (event: NarrationEvent) => void;
}): Promise<number> {
  const { lessons, log } = input;
  const on = input.on ?? (() => {});
  if (lessons.length === 0) return 0;
  const unavailable = await narrationAvailable();
  if (unavailable) {
    log(`narration: skipped: ${unavailable}`);
    on({ type: "failed", error: "Audio can't be recorded on this server right now." });
    return 0;
  }

  log(
    input.plain
      ? `narration: reading the prose of ${lessons.length} lesson(s) as written`
      : `narration: writing ${lessons.length} script(s), ${SCRIPT_CONCURRENCY} at a time`,
  );
  const scripted = await mapLimit(lessons, SCRIPT_CONCURRENCY, async (lesson) => {
    try {
      const script = input.plain
        ? plainScript(lesson)
        : await writeScript({ courseName: input.courseName, audience: input.audience, lesson, instructions: input.instructions });
      const words = script.reduce((n, s) => n + s.text.split(/\s+/).length, 0);
      log(`  script for lesson ${lesson.id}: ${script.length} segments, ${words} words`);
      on({ type: "script", lesson: lesson.id, segments: script.length });
      return { lesson, script };
    } catch (err) {
      log(`  no script for lesson ${lesson.id}: ${err instanceof Error ? err.message : String(err)}`);
      on({ type: "script-failed", lesson: lesson.id, error: "Its script couldn't be written." });
      return null;
    }
  });
  const jobs = scripted.filter((j): j is { lesson: Lesson; script: ScriptSegment[] } => j !== null);

  let recorded: Map<number, Narration>;
  try {
    recorded = await recordNarration({ jobs, log, on });
  } catch (err) {
    log(`narration: failed: ${err instanceof Error ? err.message : String(err)}`);
    on({ type: "failed", error: "The voice stopped before it finished." });
    return 0;
  }
  for (const lesson of lessons) {
    const narration = recorded.get(lesson.id);
    if (narration) lesson.narration = narration;
  }
  return recorded.size;
}
