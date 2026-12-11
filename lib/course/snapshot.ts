/**
 * Snapshot manager (§11.3) — create, load, pin.
 *
 * A snapshot is an immutable directory tree on the server filesystem; the
 * database holds the pointer. Layout:
 *
 *   $SNAPSHOT_ROOT/
 *     {courseId}/
 *       v1.0.0/
 *         manifest.json        phases, lesson index, checksums, source manifest
 *         agent.json           persona, pedagogy, commands (§8.6)
 *         lessons/{id}.json    body + exercise + widgets
 *         widgets/{id}.json    publish-time Arrow source
 *         exercises/{id}.json  starter code + harness
 *         figures/{id}.html    interactive diagrams (and {id}-light.html)
 *         narration/{id}.mp3   the lesson's recorded voice-over
 *         media/{hash}.webp    pictures from the sources that lessons show
 *       v1.1.0/ ...
 *
 * Immutability is enforced by the kernel, not by discipline: the Next container
 * mounts this tree `:ro` and only the separate builder container mounts it
 * `:rw` (§16.2). `writeSnapshot` therefore lives here but is *unreachable* from
 * the app — it throws unless the process declares itself the builder.
 */
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type {
  CourseSnapshot,
  Exercise,
  Figure,
  Lesson,
  Narration,
  Phase,
  SnapshotManifest,
  SourceImage,
  WidgetDef,
} from "./types";

// Declared before SNAPSHOT_ROOT because the root guard below throws one at
// module evaluation, which is earlier than a class declaration further down
// would have been initialised.
export class SnapshotError extends Error {}

// turbopackIgnore keeps Next's file tracer from concluding that a runtime
// path.resolve on an env var means the whole project should be bundled into the
// standalone output. The snapshot tree is a bind mount, not build input — it is
// resolved at runtime and must never be traced.
export const SNAPSHOT_ROOT = assertRealRoot(
  path.resolve(/*turbopackIgnore: true*/ process.env.SNAPSHOT_ROOT ?? "./data/snapshots"),
);

/**
 * Refuse a root inside a build output directory.
 *
 * `SNAPSHOT_ROOT` defaults to a RELATIVE path, so it resolves against
 * `process.cwd()` — and `output: "standalone"` produces a second, complete app
 * under `.next/standalone` whose cwd is itself. Starting that server (the
 * command the Dockerfile uses) silently grows a private snapshot tree there,
 * with its own copy of `.env`. That is how a course deleted from the database
 * kept re-appearing: it was still on disk under `.next/`, being served by a
 * build nobody remembered starting, against a different Postgres.
 *
 * `.next/` is gitignored, so nothing about it shows up in a diff. Fail loudly
 * instead.
 */
function assertRealRoot(dir: string): string {
  if (dir.split(path.sep).includes(".next")) {
    throw new SnapshotError(
      `SNAPSHOT_ROOT resolved inside a build output: ${dir}. ` +
        "Set SNAPSHOT_ROOT to an absolute path, or start the server from the repo root.",
    );
  }
  return dir;
}

/**
 * The builder process sets this. Nothing else may. It is a second lock behind
 * the `:ro` mount so a mistake surfaces as a clear error in dev (where both
 * processes are the same user and the mount flags do not exist) rather than as
 * an EACCES only in production.
 */
const IS_BUILDER = process.env.AGENT_TUTOR_ROLE === "builder";

/** courseId and version reach us from user input. Nothing else is accepted. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function versionDir(courseId: string, version: string): string {
  if (!SAFE_ID.test(courseId)) throw new SnapshotError(`invalid courseId: ${courseId}`);
  if (!SAFE_ID.test(version)) throw new SnapshotError(`invalid version: ${version}`);

  const dir = path.resolve(SNAPSHOT_ROOT, courseId, version);

  // Belt and braces. The regex already forbids separators and `..`, but the
  // resolved path is asserted to stay under the root regardless — a traversal
  // here reads arbitrary server files into a prompt (§15.4).
  const root = SNAPSHOT_ROOT.endsWith(path.sep)
    ? SNAPSHOT_ROOT
    : SNAPSHOT_ROOT + path.sep;
  if (!dir.startsWith(root)) throw new SnapshotError("snapshot path escapes root");

  return dir;
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await fs.readFile(file, "utf8")) as T;
}

/**
 * The fingerprint a narration carries of the lesson body it was written from.
 * Here rather than in ./narration because the app reads snapshots too, and
 * that module is builder-only.
 */
export function narrationHash(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

/** The lesson's narration still matches its body. */
export function narrationCurrent(lesson: Pick<Lesson, "content" | "narration">): boolean {
  return Boolean(lesson.narration && lesson.narration.contentHash === narrationHash(lesson.content));
}

/**
 * Newest version DIRECTORY by semver-ish ordering, or null if there is none.
 *
 * This reads the filesystem, not the database, which makes it the right answer
 * to "what version number is free?" and the WRONG answer to "what should a
 * learner be served?" — an orphaned directory outlives the rows that pointed at
 * it, and answering the second question from here is what kept deleted courses
 * readable. The builder uses it for numbering; anything user-facing passes
 * `courses.currentVersion` (see `publishedVersion` in ./owner).
 */
export async function currentVersion(courseId: string): Promise<string | null> {
  if (!SAFE_ID.test(courseId)) throw new SnapshotError(`invalid courseId: ${courseId}`);
  let entries: string[];
  try {
    entries = (
      await fs.readdir(path.resolve(SNAPSHOT_ROOT, courseId), {
        withFileTypes: true,
      })
    )
      .filter((e) => e.isDirectory() && SAFE_ID.test(e.name))
      .map((e) => e.name);
  } catch {
    return null;
  }
  return entries.sort(compareVersions).at(-1) ?? null;
}

function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    v.replace(/^v/, "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return a.localeCompare(b);
}

/**
 * Load a pinned snapshot.
 *
 * `version` is REQUIRED for an active session and the caller is expected to
 * pass `sessions.snapshotVersion` — resolving "current" mid-session would swap
 * layer 2 of the cached prefix under the learner, which is both a curriculum
 * shift and a total cache miss (§9.3).
 */
export async function loadSnapshot(
  courseId: string,
  version?: string,
): Promise<CourseSnapshot> {
  const v = version ?? (await currentVersion(courseId));
  if (!v) throw new SnapshotError(`course ${courseId} has no published snapshot`);

  const dir = versionDir(courseId, v);
  const manifest = await readJson<SnapshotManifest>(
    path.join(dir, "manifest.json"),
  );

  // Lesson bodies stay on disk. The course layer only ever needs the index
  // (§9.5) — pulling 46k tokens of markdown into memory per session would be
  // paying for the caching design twice.
  const phases: Phase[] = manifest.phases.map((p) => ({
    id: p.id,
    title: p.title,
    quiz: p.quiz,
    lessons: p.lessons.map((l) => ({
      id: l.id,
      title: l.title,
      estimatedMinutes: l.estimatedMinutes,
      objectives: l.objectives,
      sources: l.sources,
      content: "", // lazily read by readLesson()
    })),
  }));

  return {
    ...manifest,
    version: v,
    courseId,
    dir,
    phases,
    metadata: {
      ...manifest.metadata,
      tags: asList(manifest.metadata?.tags),
      prerequisites: asList(manifest.metadata?.prerequisites),
    },
    agentConfig: {
      ...manifest.agentConfig,
      persona: {
        ...manifest.agentConfig.persona,
        expertise: asList(manifest.agentConfig?.persona?.expertise),
      },
      pedagogy: {
        ...manifest.agentConfig.pedagogy,
        runningExampleSuggestions: asList(
          manifest.agentConfig?.pedagogy?.runningExampleSuggestions,
        ),
      },
    },
  };
}

/**
 * Coerce a list field read back off disk.
 *
 * A snapshot is frozen model output. The builder validates these fields on the
 * way in now, but snapshots published before it did are immutable and still on
 * disk — and a `string` where the type says `string[]` does not fail here, it
 * fails four layers away inside `buildCourseLayer` on `.join(", ")`, which
 * takes the whole session page down with it.
 *
 * Deterministic, so layer 2 stays byte-stable for the same snapshot, which is
 * the property the prompt cache depends on.
 */
function asList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === "string");
  }
  if (typeof value === "string") {
    return value
      .split(/[,;\n]/)
      .map((v) => v.trim())
      .filter(Boolean);
  }
  return [];
}

/** Read one lesson body from a loaded snapshot. Backs the `readLesson` tool. */
/**
 * Lessons that carry an exercise, read from the manifest's own flags.
 *
 * `loadSnapshot` drops `hasExercise` on purpose: its phases feed the course
 * layer, a cached prompt prefix, and a field added there would change the
 * prefix every live session replays. The player's outline wants the flag, so
 * it reads it here instead.
 */
export async function exerciseLessonIds(dir: string): Promise<Set<number>> {
  try {
    const manifest = await readJson<SnapshotManifest>(path.join(dir, "manifest.json"));
    return new Set(
      manifest.phases.flatMap((p) => p.lessons).filter((l) => l.hasExercise).map((l) => l.id),
    );
  } catch {
    return new Set();
  }
}

export async function readLesson(
  snapshot: CourseSnapshot,
  lessonId: number,
): Promise<Lesson> {
  if (!Number.isInteger(lessonId)) throw new SnapshotError("lessonId must be an integer");
  const file = path.join(snapshot.dir, "lessons", `${lessonId}.json`);
  if (!file.startsWith(snapshot.dir + path.sep)) {
    throw new SnapshotError("lesson path escapes snapshot");
  }
  try {
    return await readJson<Lesson>(file);
  } catch {
    throw new SnapshotError(`lesson ${lessonId} not found in ${snapshot.version}`);
  }
}

export async function readExercise(
  snapshot: CourseSnapshot,
  exerciseId: string,
): Promise<Exercise> {
  if (!SAFE_ID.test(exerciseId)) throw new SnapshotError(`invalid exerciseId: ${exerciseId}`);
  return readJson<Exercise>(
    path.join(snapshot.dir, "exercises", `${exerciseId}.json`),
  );
}

export async function readWidget(
  snapshot: CourseSnapshot,
  widgetId: string,
): Promise<WidgetDef> {
  if (!SAFE_ID.test(widgetId)) throw new SnapshotError(`invalid widgetId: ${widgetId}`);
  return readJson<WidgetDef>(path.join(snapshot.dir, "widgets", `${widgetId}.json`));
}

/**
 * One figure page, in the theme asked for. A figure built without a light
 * page serves its dark one rather than nothing.
 */
export async function readFigure(
  snapshot: Pick<CourseSnapshot, "dir" | "version">,
  figureId: string,
  theme: "dark" | "light",
): Promise<string> {
  if (!SAFE_ID.test(figureId)) throw new SnapshotError(`invalid figureId: ${figureId}`);
  const dir = path.join(snapshot.dir, "figures");
  if (theme === "light") {
    const light = await fs.readFile(path.join(dir, `${figureId}-light.html`), "utf8").catch(() => null);
    if (light !== null) return light;
  }
  try {
    return await fs.readFile(path.join(dir, `${figureId}.html`), "utf8");
  } catch {
    throw new SnapshotError(`figure ${figureId} not found in ${snapshot.version}`);
  }
}

/** A source picture's file name: its hash, as `normaliseImage` names it. */
export const MEDIA_FILE = /^[a-f0-9]{16}\.webp$/;

/** One source picture a lesson shows, as WebP bytes. */
export async function readMedia(
  snapshot: Pick<CourseSnapshot, "dir" | "version">,
  file: string,
): Promise<Buffer> {
  if (!MEDIA_FILE.test(file)) throw new SnapshotError(`invalid media file: ${file}`);
  try {
    return await fs.readFile(path.join(snapshot.dir, "media", file));
  } catch {
    throw new SnapshotError(`media ${file} not found in ${snapshot.version}`);
  }
}

/** One lesson's recorded voice-over, as MP3 bytes. */
export async function readNarration(
  snapshot: Pick<CourseSnapshot, "dir" | "version">,
  lessonId: number,
): Promise<Buffer> {
  if (!Number.isInteger(lessonId) || lessonId < 0) throw new SnapshotError("lessonId must be an integer");
  try {
    return await fs.readFile(path.join(snapshot.dir, "narration", `${lessonId}.mp3`));
  } catch {
    throw new SnapshotError(`narration for lesson ${lessonId} not found in ${snapshot.version}`);
  }
}

/**
 * A published version read back whole, in the shape `writeSnapshot` takes:
 * every lesson body, every figure with its pages, and every narration with
 * its audio. For republishing a
 * course with one part changed (`builder figure` adds a figure to a lesson)
 * without rebuilding the rest. Builder process only, in practice; reading is
 * harmless anywhere.
 */
export async function loadDefinition(
  courseId: string,
  version?: string,
): Promise<{ version: string; snapshot: WriteSnapshotInput["snapshot"] }> {
  const loaded = await loadSnapshot(courseId, version);
  const phases: Phase[] = [];
  for (const phase of loaded.phases) {
    const lessons: Lesson[] = [];
    for (const summary of phase.lessons) {
      const lesson = await readLesson(loaded, summary.id);
      if (lesson.figures?.length) {
        lesson.figures = await Promise.all(
          lesson.figures.map(async (f) => {
            const html = await readFigure(loaded, f.id, "dark");
            const light = await readFigure(loaded, f.id, "light");
            return { ...f, html, ...(light !== html ? { htmlLight: light } : {}) };
          }),
        );
      }
      if (lesson.narration) {
        lesson.narration = { ...lesson.narration, audio: new Uint8Array(await readNarration(loaded, lesson.id)) };
      }
      if (lesson.images?.length) {
        lesson.images = await Promise.all(
          lesson.images.map(async (img) => ({ ...img, bytes: new Uint8Array(await readMedia(loaded, img.file)) })),
        );
      }
      lessons.push(lesson);
    }
    phases.push({ id: phase.id, title: phase.title, ...(phase.quiz ? { quiz: phase.quiz } : {}), lessons });
  }
  return {
    version: loaded.version,
    snapshot: {
      createdAt: loaded.createdAt,
      sourceManifest: loaded.sourceManifest,
      metadata: loaded.metadata,
      agentConfig: loaded.agentConfig,
      runtime: loaded.runtime,
      phases,
    },
  };
}

/** Flat lesson index, cheap — the manifest already carries it. */
export function lessonIndex(
  snapshot: CourseSnapshot,
): { id: number; title: string; phase: string }[] {
  return snapshot.phases.flatMap((p) =>
    p.lessons.map((l) => ({ id: l.id, title: l.title, phase: p.title })),
  );
}

export function findLesson(
  snapshot: CourseSnapshot,
  lessonId: number,
): { lesson: Lesson; phase: Phase; phaseIndex: number } | null {
  for (const [i, phase] of snapshot.phases.entries()) {
    const lesson = phase.lessons.find((l) => l.id === lessonId);
    if (lesson) return { lesson, phase, phaseIndex: i };
  }
  return null;
}

// --- Writing. Builder process only. -----------------------------------------

export interface WriteSnapshotInput {
  courseId: string;
  version: string;
  snapshot: Omit<CourseSnapshot, "dir" | "version" | "courseId">;
}

/**
 * Write a new immutable version directory and return its path.
 *
 * The directory is built under a `.tmp-` sibling and renamed into place, so a
 * crashed publish never leaves a half-written version that `currentVersion`
 * would happily hand to a learner. `manifest.json` is written LAST, inside the
 * temp dir, because its presence is what makes a directory a snapshot.
 */
export async function writeSnapshot(input: WriteSnapshotInput): Promise<{
  dir: string;
  manifestDigest: string;
  lessonCount: number;
  phaseCount: number;
  /** Lessons whose narration was left out because their body had changed since it was recorded. */
  narrationDropped: number[];
}> {
  if (!IS_BUILDER) {
    throw new SnapshotError(
      "snapshots are writable only by the builder process " +
        "(AGENT_TUTOR_ROLE=builder). The app container mounts them :ro (§16.2).",
    );
  }

  const { courseId, version, snapshot } = input;
  const finalDir = versionDir(courseId, version);

  try {
    await fs.access(finalDir);
    throw new SnapshotError(
      `${courseId}/${version} already exists — snapshots are immutable, publish a new version`,
    );
  } catch (err) {
    if (err instanceof SnapshotError) throw err;
    // ENOENT is the happy path.
  }

  const tmpDir = `${finalDir}.tmp-${process.pid}`;
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.mkdir(path.join(tmpDir, "lessons"), { recursive: true });
  await fs.mkdir(path.join(tmpDir, "widgets"), { recursive: true });
  await fs.mkdir(path.join(tmpDir, "exercises"), { recursive: true });
  await fs.mkdir(path.join(tmpDir, "figures"), { recursive: true });
  await fs.mkdir(path.join(tmpDir, "narration"), { recursive: true });
  await fs.mkdir(path.join(tmpDir, "media"), { recursive: true });

  const checksums: Record<string, string> = {};
  const writeRaw = async (rel: string, body: string) => {
    await fs.writeFile(path.join(tmpDir, rel), body, "utf8");
    checksums[rel] = createHash("sha256").update(body).digest("hex");
  };
  const write = (rel: string, value: unknown) => writeRaw(rel, JSON.stringify(value, null, 2));
  const writeBytes = async (rel: string, body: Uint8Array) => {
    await fs.writeFile(path.join(tmpDir, rel), body);
    checksums[rel] = createHash("sha256").update(body).digest("hex");
  };
  const narrationDropped: number[] = [];

  let lessonCount = 0;
  for (const phase of snapshot.phases) {
    for (const lesson of phase.lessons) {
      // Figure pages go to their own files; the lesson keeps the reference.
      const figures: Figure[] = [];
      for (const figure of lesson.figures ?? []) {
        // `-light` is the light page's suffix; an id ending in it would land
        // on another figure's light page.
        if (!SAFE_ID.test(figure.id) || figure.id.endsWith("-light")) {
          throw new SnapshotError(`invalid figure id: ${figure.id}`);
        }
        if (!figure.html) throw new SnapshotError(`figure ${figure.id} has no page`);
        await writeRaw(`figures/${figure.id}.html`, figure.html);
        if (figure.htmlLight) await writeRaw(`figures/${figure.id}-light.html`, figure.htmlLight);
        figures.push({ id: figure.id, title: figure.title, caption: figure.caption });
      }
      // The audio goes to its own file too. A narration recorded from an
      // earlier body (the review revised the lesson, say) reads a lesson that
      // no longer exists, so it is left out rather than shipped.
      let narration: Narration | undefined;
      if (lesson.narration) {
        if (!narrationCurrent(lesson)) {
          narrationDropped.push(lesson.id);
        } else {
          const { audio, ...meta } = lesson.narration;
          if (!audio?.byteLength) throw new SnapshotError(`narration for lesson ${lesson.id} has no audio`);
          await writeBytes(`narration/${lesson.id}.mp3`, audio);
          narration = { ...meta, file: `${lesson.id}.mp3` };
        }
      }
      // Source pictures too: one file each, shared by every lesson that
      // shows it, and the lesson keeps what the reader and the tutor need.
      const images: SourceImage[] = [];
      for (const img of lesson.images ?? []) {
        if (!MEDIA_FILE.test(img.file)) throw new SnapshotError(`invalid media file: ${img.file}`);
        const { bytes, ...meta } = img;
        if (!checksums[`media/${img.file}`]) {
          if (!bytes?.byteLength) throw new SnapshotError(`picture ${img.id} in lesson ${lesson.id} has no bytes`);
          await writeBytes(`media/${img.file}`, bytes);
        }
        images.push(meta);
      }
      const { narration: _incoming, images: _pictures, ...body } = lesson;
      await write(`lessons/${lesson.id}.json`, {
        ...body,
        ...(lesson.figures ? { figures } : {}),
        ...(images.length ? { images } : {}),
        ...(narration ? { narration } : {}),
      });
      lessonCount++;
      if (lesson.exercise) await write(`exercises/${lesson.exercise.id}.json`, lesson.exercise);
      for (const widget of lesson.widgets ?? []) {
        await write(`widgets/${widget.id}.json`, widget);
      }
    }
  }

  await write("agent.json", snapshot.agentConfig);

  const manifest: SnapshotManifest = {
    ...snapshot,
    version,
    courseId,
    checksums,
    phases: snapshot.phases.map((p) => ({
      id: p.id,
      title: p.title,
      quiz: p.quiz,
      lessons: p.lessons.map((l) => ({
        id: l.id,
        title: l.title,
        estimatedMinutes: l.estimatedMinutes,
        objectives: l.objectives,
        sources: l.sources,
        hasExercise: Boolean(l.exercise),
        widgetIds: (l.widgets ?? []).map((w) => w.id),
        figureIds: (l.figures ?? []).map((f) => f.id),
      })),
    })),
  };

  const manifestBody = JSON.stringify(manifest, null, 2);
  await fs.writeFile(path.join(tmpDir, "manifest.json"), manifestBody, "utf8");
  await fs.rename(tmpDir, finalDir);

  // Best-effort read-only bit. On the production host the `:ro` mount is the
  // real control; this only makes an accidental in-place edit fail loudly on a
  // dev box where both roles share a filesystem.
  await chmodTreeReadOnly(finalDir);

  return {
    dir: finalDir,
    manifestDigest: createHash("sha256").update(manifestBody).digest("hex"),
    lessonCount,
    phaseCount: snapshot.phases.length,
    narrationDropped,
  };
}

async function chmodTreeReadOnly(dir: string): Promise<void> {
  try {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await chmodTreeReadOnly(full);
      else await fs.chmod(full, 0o444);
    }
    await fs.chmod(dir, 0o555);
  } catch {
    // Windows dev boxes and some mounts do not honour this. Not fatal.
  }
}

/**
 * Take the read-only bits back off a tree so it can be removed.
 *
 * `writeSnapshot` leaves 0o444 files inside a 0o555 directory, so `fs.rm`
 * fails on a snapshot without this. Lives here rather than in `publish.ts`
 * because it is the exact inverse of `chmodTreeReadOnly` above, and the two
 * drift apart if they sit in different files.
 */
export async function chmodTreeWritable(dir: string): Promise<void> {
  await fs.chmod(dir, 0o755).catch(() => {});
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await chmodTreeWritable(full);
    else await fs.chmod(full, 0o644).catch(() => {});
  }
}

/** Every version of one course. Validated the same way `versionDir` is. */
function courseDir(courseId: string): string {
  if (!SAFE_ID.test(courseId)) throw new SnapshotError(`invalid courseId: ${courseId}`);
  const dir = path.resolve(SNAPSHOT_ROOT, courseId);
  const root = SNAPSHOT_ROOT.endsWith(path.sep) ? SNAPSHOT_ROOT : SNAPSHOT_ROOT + path.sep;
  if (!dir.startsWith(root)) throw new SnapshotError("snapshot path escapes root");
  return dir;
}

/**
 * Delete every version of one course.
 *
 * Builder-only, for the same reason writing is: the app container mounts this
 * tree `:ro`, so a Server Action that deleted snapshots would be claiming a
 * permission it does not have. Deleting a course's database rows (by SQL,
 * since there is no delete in the app now); `reapOrphanSnapshots` in the builder removes what they
 * pointed at.
 */
export async function removeCourseSnapshots(courseId: string): Promise<boolean> {
  if (!IS_BUILDER) {
    throw new SnapshotError(
      "snapshots are removable only by the builder process (AGENT_TUTOR_ROLE=builder)",
    );
  }
  const dir = courseDir(courseId);
  try {
    await fs.access(dir);
  } catch {
    return false;
  }
  await chmodTreeWritable(dir);
  await fs.rm(dir, { recursive: true, force: true });
  return true;
}

/** Course ids with a directory in the tree, whether or not the database knows them. */
export async function courseIdsOnDisk(): Promise<string[]> {
  try {
    const entries = await fs.readdir(SNAPSHOT_ROOT, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && SAFE_ID.test(e.name)).map((e) => e.name);
  } catch {
    return [];
  }
}

export const __test = { versionDir, compareVersions, courseDir };
