/**
 * Audio jobs: recording narration for some lessons of a published course, in
 * the background, one queued job at a time.
 *
 * Pure on purpose. The builder folds recorder events into `NarrationProgress`
 * with `applyNarrationEvent`; the app turns job rows into what the creator sees
 * with `courseAudio`; the browser reads percentages and time left from the
 * same shapes. Nothing here touches the database or the disk.
 */

/** A window event: a page queued audio, so the sidebar's card should look again. */
export const AUDIO_CHANGED = "agent-tutor:audio-changed";

/** Which lessons a narrate job records, and how to name it to a person. */
export interface NarrationScope {
  phaseId: string;
  phaseTitle: string;
  lessonIds: number[];
  /** "Chapter 2: Signals" or "Lesson 5: Effects". */
  label: string;
  /** Read each lesson's prose as written, with no model call (the CLI's --plain). */
  plain?: boolean;
}

export type LessonStep = "waiting" | "script" | "recording" | "done" | "failed";

export interface LessonProgress {
  id: number;
  step: LessonStep;
  /** Sentences recorded, and how many the script has (0 until it is written). */
  done: number;
  of: number;
  error?: string;
}

export interface NarrationProgress {
  step: "scripts" | "voice" | "recording" | "publishing" | "done";
  lessons: LessonProgress[];
  /** When the voice started on the first sentence, for the time estimate. */
  recordingSince?: string;
  /** Set once, when the whole run stops. */
  error?: string;
}

/** What the narration pass reports as it goes (lib/course/narration.ts). */
export type NarrationEvent =
  | { type: "script"; lesson: number; segments: number }
  | { type: "script-failed"; lesson: number; error: string }
  | { type: "voice" }
  | { type: "segment"; lesson: number; done: number; of: number }
  | { type: "lesson"; lesson: number }
  | { type: "lesson-failed"; lesson: number; error: string }
  | { type: "failed"; error: string };

export function startProgress(lessonIds: number[]): NarrationProgress {
  return { step: "scripts", lessons: lessonIds.map((id) => ({ id, step: "script", done: 0, of: 0 })) };
}

export function applyNarrationEvent(
  progress: NarrationProgress,
  event: NarrationEvent,
  now: () => Date = () => new Date(),
): NarrationProgress {
  const lessons = (fn: (l: LessonProgress) => LessonProgress) => progress.lessons.map(fn);
  const only = (id: number, patch: Partial<LessonProgress>) =>
    lessons((l) => (l.id === id ? { ...l, ...patch } : l));

  switch (event.type) {
    case "script":
      return { ...progress, lessons: only(event.lesson, { step: "waiting", of: event.segments }) };
    case "script-failed":
      return { ...progress, lessons: only(event.lesson, { step: "failed", error: event.error }) };
    case "voice":
      return { ...progress, step: "voice" };
    case "segment":
      return {
        ...progress,
        step: "recording",
        recordingSince: progress.recordingSince ?? now().toISOString(),
        lessons: only(event.lesson, { step: "recording", done: event.done, of: event.of }),
      };
    case "lesson":
      return { ...progress, lessons: lessons((l) => (l.id === event.lesson ? { ...l, step: "done", done: l.of } : l)) };
    case "lesson-failed":
      return { ...progress, lessons: only(event.lesson, { step: "failed", error: event.error }) };
    case "failed":
      return {
        ...progress,
        error: event.error,
        lessons: lessons((l) => (l.step === "done" || l.step === "failed" ? l : { ...l, step: "failed", error: event.error })),
      };
  }
}

/** How far a lesson is, 0 to 1. Writing its script counts as nothing yet. */
export function lessonFraction(l: Pick<LessonProgress, "step" | "done" | "of">): number {
  if (l.step === "done") return 1;
  if (l.step === "recording" && l.of > 0) return Math.min(1, l.done / l.of);
  return 0;
}

/**
 * Time left, from how fast the voice has gone so far. Null until there is
 * enough of a sample to be honest about it.
 */
export function secondsLeft(progress: NarrationProgress, now: Date = new Date()): number | null {
  if (!progress.recordingSince || progress.step !== "recording") return null;
  const live = progress.lessons.filter((l) => l.step !== "failed");
  const total = live.reduce((n, l) => n + l.of, 0);
  const done = live.reduce((n, l) => n + (l.step === "done" ? l.of : l.done), 0);
  const elapsed = (now.getTime() - new Date(progress.recordingSince).getTime()) / 1000;
  if (total === 0 || done < 6 || elapsed < 20 || done >= total) return null;
  return Math.round((elapsed / done) * (total - done));
}

export function minutesLeft(seconds: number | null): string | null {
  if (seconds === null) return null;
  if (seconds < 90) return "about a minute left";
  return `about ${Math.round(seconds / 60)} min left`;
}

// --- What the creator sees ----------------------------------------------------

export type AudioState = "none" | "queued" | "working" | "ready" | "failed";

export interface LessonAudio {
  id: number;
  title: string;
  state: AudioState;
  /** While working: the step, and sentences done of the script's total. */
  step?: LessonStep;
  done?: number;
  of?: number;
  error?: string;
}

export interface AudioJobView {
  id: string;
  status: "queued" | "running";
  label: string;
  /** Jobs on this course ahead of it, when queued. */
  ahead: number;
  /** 0 to 1 over the lessons it records. */
  fraction: number;
  /** "scripts", "voice", "recording" or "publishing", when running. */
  step: NarrationProgress["step"] | null;
  /** The lesson it is on, when recording. */
  current: { id: number; index: number; of: number } | null;
  secondsLeft: number | null;
}

export interface ChapterAudio {
  id: string;
  title: string;
  state: AudioState;
  ready: number;
  lessons: LessonAudio[];
  /** The live job that covers this chapter (or part of it), if any. */
  job: AudioJobView | null;
}

export interface CourseAudio {
  chapters: ChapterAudio[];
  ready: number;
  total: number;
  /** Anything queued or running: the page polls while this is true. */
  live: boolean;
}

export interface AudioJobRow {
  id: string;
  /** "fetching" belongs to builds from a repository; an audio job never has it. */
  status: "fetching" | "queued" | "running" | "succeeded" | "failed";
  scope: NarrationScope | null;
  progress: NarrationProgress | null;
  log: string | null;
  createdAt: Date | string;
}

/** The reason a failed job gives, from its progress or the last line of its log. */
export function jobFailure(job: Pick<AudioJobRow, "progress" | "log">): string {
  if (job.progress?.error) return job.progress.error;
  const line = job.log?.split("\n").reverse().find((l) => l.startsWith("FAILED: "));
  return line ? line.slice("FAILED: ".length) : "The recording stopped.";
}

export function audioJobView(job: AudioJobRow, ahead: number, now: Date = new Date()): AudioJobView {
  const lessons = job.progress?.lessons ?? [];
  const counted = lessons.filter((l) => l.step !== "failed");
  const fraction = counted.length ? counted.reduce((n, l) => n + lessonFraction(l), 0) / counted.length : 0;
  const at = lessons.findIndex((l) => l.step === "recording");
  return {
    id: job.id,
    status: job.status === "running" ? "running" : "queued",
    label: job.scope?.label ?? "Audio",
    ahead,
    fraction,
    step: job.status === "running" ? (job.progress?.step ?? "scripts") : null,
    current: at >= 0 ? { id: lessons[at]!.id, index: at + 1, of: lessons.length } : null,
    secondsLeft: job.progress ? secondsLeft(job.progress, now) : null,
  };
}

/**
 * Every chapter and lesson of the course's current version, with its audio
 * state. `narrated` is the lessons whose audio is in that version; `jobs` are
 * the course's narrate jobs, any order.
 *
 * A live job wins over everything; then audio that exists; then the newest
 * finished job that tried the lesson and failed it.
 */
export function courseAudio(input: {
  phases: { id: string; title: string; lessons: { id: number; title: string }[] }[];
  narrated: ReadonlySet<number>;
  jobs: AudioJobRow[];
  now?: Date;
}): CourseAudio {
  const now = input.now ?? new Date();
  const time = (j: AudioJobRow) => new Date(j.createdAt).getTime();
  const jobs = [...input.jobs].sort((a, b) => time(b) - time(a));
  const live = jobs.filter((j) => j.status === "queued" || j.status === "running");
  // Oldest first is the order the builder takes them in.
  const line = [...live].sort((a, b) => time(a) - time(b));
  const views = new Map(live.map((j) => [j.id, audioJobView(j, line.indexOf(j), now)]));

  const chapters = input.phases.map((phase): ChapterAudio => {
    let chapterJob: AudioJobView | null = null;
    const lessons = phase.lessons.map((lesson): LessonAudio => {
      const base = { id: lesson.id, title: lesson.title };
      const job = live.find((j) => j.scope?.lessonIds.includes(lesson.id));
      if (job) {
        const view = views.get(job.id)!;
        // The running job beats a queued one when both touch the chapter.
        if (!chapterJob || (view.status === "running" && chapterJob.status !== "running")) chapterJob = view;
        const p = job.progress?.lessons.find((l) => l.id === lesson.id);
        if (job.status === "queued") return { ...base, state: "queued" };
        if (p?.step === "failed") return { ...base, state: "failed", error: p.error };
        if (p?.step === "done" && input.narrated.has(lesson.id)) return { ...base, state: "ready" };
        return { ...base, state: "working", step: p?.step ?? "script", done: p?.done ?? 0, of: p?.of ?? 0 };
      }
      if (input.narrated.has(lesson.id)) return { ...base, state: "ready" };
      const last = jobs.find((j) => j.scope?.lessonIds.includes(lesson.id));
      if (last?.status === "failed") return { ...base, state: "failed", error: jobFailure(last) };
      if (last?.status === "succeeded") {
        const p = last.progress?.lessons.find((l) => l.id === lesson.id);
        if (p?.step === "failed") return { ...base, state: "failed", error: p.error ?? "This lesson couldn't be recorded." };
      }
      return { ...base, state: "none" };
    });

    const has = (s: AudioState) => lessons.some((l) => l.state === s);
    const ready = lessons.filter((l) => l.state === "ready").length;
    const state: AudioState = has("working")
      ? "working"
      : has("queued")
        ? "queued"
        : ready === lessons.length && lessons.length > 0
          ? "ready"
          : has("failed")
            ? "failed"
            : "none";
    return { id: phase.id, title: phase.title, state, ready, lessons, job: chapterJob };
  });

  return {
    chapters,
    ready: chapters.reduce((n, c) => n + c.ready, 0),
    total: chapters.reduce((n, c) => n + c.lessons.length, 0),
    live: live.length > 0,
  };
}

/** The label a job carries: a whole chapter, or one lesson of it. */
export function scopeLabel(
  chapter: { index: number; title: string },
  lesson?: { id: number; title: string },
): string {
  return lesson ? `Lesson ${lesson.id}: ${lesson.title}` : `Chapter ${chapter.index}: ${chapter.title}`;
}
