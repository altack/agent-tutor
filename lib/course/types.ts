/**
 * The internal course format (§8.4). Creators never author this — the Course
 * Builder Agent emits it and the snapshot manager freezes it onto disk.
 *
 * Two shapes here differ from the blueprint's listing, both because §9.5's
 * `buildCourseLayer` was written against fields §8.4 does not define:
 *
 *  - `Phase.title` (§8.4 called it `name`, §9.5 read `.title`). One name, and
 *    it is `title`.
 *  - `pedagogy.maxConceptsPerMessage` and `pedagogy.alwaysShowCodeFirst` exist
 *    here because the course layer interpolates them. A field the prompt reads
 *    but the schema does not declare is a runtime `undefined` inside the one
 *    string the whole cache design depends on being byte-stable.
 */

export type Difficulty = "beginner" | "intermediate" | "advanced";

export interface CourseSnapshot {
  version: string; // Semver, auto-incremented on publish
  createdAt: string; // ISO timestamp
  courseId: string;
  sourceManifest: SourceManifest;
  metadata: CourseMetadata;
  agentConfig: AgentConfig;
  runtime: RuntimeConfig;
  phases: Phase[];

  /** Absolute path of the version directory. Filled in by `loadSnapshot`. */
  dir: string;
}

export interface CourseMetadata {
  name: string;
  slug: string;
  description: string;
  difficulty: Difficulty;
  language: string;
  tags: string[];
  estimatedHours: number;
  targetAudience: string;
  prerequisites: string[];
}

export interface AgentConfig {
  /** Model the tutor runs on. Pinned per session at open (§9.3). */
  model?: string;
  persona: {
    name: string;
    personality: string; // System prompt personality section
    expertise: string[];
    tone: "conversational" | "academic" | "casual";
  };
  pedagogy: {
    approach: "code-first" | "theory-first" | "socratic";
    pacing: "adaptive" | "fixed";
    maxConceptsPerMessage: number;
    alwaysShowCodeFirst: boolean;
    useRunningExample: boolean;
    runningExampleSuggestions: string[];
    challengeAfterEachConcept: boolean;
  };
  commands: Record<string, string>;
  /**
   * Course-specific tutor instructions. Text ONLY — schema-validated on publish
   * so injected source material cannot define a tool, change a permission, or
   * introduce a command through this field (§15.3).
   */
  systemPromptExtensions: string;
}

export interface RuntimeConfig {
  languages: string[];
  nodeVersion?: string;
  dependencies?: Record<string, string>;
  /**
   * OCI image NAME the grader boots for this course, pinned to the snapshot. It
   * bakes `node_modules` and the test harness so a warm box needs no install —
   * which is the whole reason the OCI-native runtime was chosen over a
   * shared-kernel jail. Built from grader/images/ by `pnpm grader:image`; a
   * name, never a path, so the snapshot means the same thing on every machine.
   */
  harnessImage?: string;
}

export interface Phase {
  id: string;
  /** §8.4 called this `name`; §9.5 read `.title`. `title` wins. */
  title: string;
  lessons: Lesson[];
  quiz?: Quiz;
}

export interface Lesson {
  id: number;
  title: string;
  estimatedMinutes: number;
  objectives: string[];
  /** Markdown body. Stored in `lessons/{id}.json`, not inlined in the manifest. */
  content: string;
  exercise?: Exercise;
  widgets?: WidgetDef[];
  /**
   * Interactive diagrams built in advance by the builder: the lesson's idea
   * drawn as its own parts, which the learner clicks or steps through. Only
   * some lessons have one; the planner decides where seeing it teaches more
   * than prose does. Older versions hold isometric Anatomy figures instead.
   */
  figures?: Figure[];
  /**
   * Pictures from the course's sources (a PDF's diagram, a page's chart),
   * each shown where the body places it with `:::figure <id>`.
   */
  images?: SourceImage[];
  /**
   * A recorded voice-over: the course's teacher talking the learner through
   * this lesson while they read it. Recorded by the builder, never live.
   */
  narration?: Narration;
  /** Source files this lesson was distilled from — provenance for `refresh`. */
  sources?: string[];
}

/**
 * A lesson's voice-over. The script is written for the ear (what a teacher
 * would say about the lesson on screen, code explained in words), and each
 * segment of it belongs to one block of the lesson body, so the reader can
 * mark the block being talked about.
 */
export interface Narration {
  /** The audio, under `narration/` in the version directory: `{lessonId}.mp3`. */
  file: string;
  durationS: number;
  /** Which model and voice read it, e.g. `chatterbox-multilingual-v3/builtin`. */
  voice: string;
  /**
   * sha256 of the lesson body the script was written from. A body that no
   * longer matches has outgrown its narration, and `writeSnapshot` drops it
   * rather than ship audio that reads a different lesson.
   */
  contentHash: string;
  segments: NarrationSegment[];
  /**
   * The MP3 itself. Present only on the way into `writeSnapshot`, which writes
   * it to its own file, as with a figure's pages.
   */
  audio?: Uint8Array;
}

export interface NarrationSegment {
  /** The block of the lesson body it talks about: see `lessonBlocks`. */
  block: number;
  /** Seconds into the audio. */
  start: number;
  end: number;
  text: string;
}

/**
 * A figure: a standalone interactive page (SVG plus its own script) that the
 * reader shows in a sandboxed iframe, never inline. It is model-authored code
 * built from creator-supplied material, so it runs at an opaque origin with
 * no network: see app/api/figure.
 */
export interface Figure {
  /** Same shape as every other id that becomes a file name. */
  id: string;
  title: string;
  /** The true caption shown under the card. */
  caption: string;
  /**
   * The pages themselves, dark and light. Present only on the way into
   * `writeSnapshot`, which writes them to `figures/{id}.html` and
   * `figures/{id}-light.html` and keeps them out of the lesson JSON: a figure
   * is 100 KB to 1.6 MB, and lesson JSON is read on every lesson open.
   */
  html?: string;
  htmlLight?: string;
}

/**
 * A picture taken from a source, as a lesson shows it. The builder read it
 * first (lib/course/image-cards.ts): `alt` and `description` come from that
 * reading after it was checked, never from the picture's own claims.
 */
export interface SourceImage {
  /** The picture's hash: the id `:::figure` names, and its file's name. */
  id: string;
  /** Under `media/` in the version directory. */
  file: string;
  width: number;
  height: number;
  kind: string;
  alt: string;
  /** What a screen reader hears, and what the tutor knows of it. */
  description: string;
  /** Where it came from: "From Architecture.pdf, page 12". */
  credit: string;
  /** The bytes, only on the way into `writeSnapshot`. */
  bytes?: Uint8Array;
}

/** Manifest-level lesson entry: everything but the body. */
export type LessonSummary = Omit<Lesson, "content" | "exercise" | "widgets" | "figures" | "images" | "narration"> & {
  hasExercise: boolean;
  widgetIds: string[];
  /** Absent in snapshots written before figures existed. */
  figureIds?: string[];
};

export interface Exercise {
  id: string;
  title: string;
  instructions: string;
  starterCode?: string;
  solutionCode?: string; // Hidden from the learner and from the tutor's prompt
  /**
   * A node:test file that grades the exercise. It is written into the grader
   * box as `solution.test.ts` beside the learner's `solution.ts`, and imports
   * from it with the extension: `import { addTodo } from './solution.ts'`.
   * TypeScript runs through Node's type stripping, so use erasable syntax only
   * (no enums, no parameter properties). Needs a grader image with the
   * AgentTutor harness — see grader/. Hidden from the learner and the tutor;
   * both see failures, never the tests.
   */
  testCode?: string;
  hints: string[];
  timeout: number;
}

/**
 * A publish-time Arrow widget. `source` is the exact map `ArrowIsland` mounts:
 * exactly one `main.ts` or `main.js` whose default export is the template, plus
 * an optional `main.css`.
 */
export interface WidgetDef {
  id: string;
  title: string;
  source: Record<string, string>;
  /** Keys of the session context slice this widget pulls via the host bridge. */
  contextKeys?: string[];
}

export interface Quiz {
  questions: QuizQuestion[];
}

export interface QuizQuestion {
  id: string;
  type: "multiple-choice" | "code-completion" | "free-response";
  question: string;
  options?: string[];
  template?: string;
  correct?: string | number;
  rubric?: string[];
  explanation: string;
}

export interface QuizResultDetail {
  questionId: string;
  answer: string;
  correct: boolean;
}

export interface SourceManifest {
  sources: SourceEntry[];
  fetchedAt: string;
}

export interface SourceEntry {
  type: "markdown" | "pdf" | "url" | "git" | "text" | "transcript";
  uri: string;
  hash: string;
  title?: string;
}

/** manifest.json — the snapshot without lesson bodies. */
export interface SnapshotManifest
  extends Omit<CourseSnapshot, "phases" | "dir"> {
  phases: (Omit<Phase, "lessons"> & { lessons: LessonSummary[] })[];
  checksums: Record<string, string>;
}
