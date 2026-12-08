/**
 * Where a grader image comes from: a local OCI layout if this machine has
 * built one, otherwise the registry.
 *
 * A snapshot pins an image NAME (`runtime.harnessImage`), never a path. The
 * name has to mean the same thing on every machine that serves the course,
 * and a path would freeze one box's filesystem into an immutable snapshot.
 * Resolution is the deployment's business: here, a layout under
 * GRADER_IMAGE_ROOT written by `pnpm grader:image` wins, and anything else is
 * pulled by Boxlite as a registry reference.
 *
 * Local wins on purpose. Grader boxes run with the network disabled, and a dev
 * box behind TLS inspection cannot pull through Boxlite at all, so the image
 * you just built is the one that should run. It also means a local layout can
 * shadow a registry image of the same name: build under a name you own.
 */
import { existsSync } from "node:fs";
import path from "node:path";

export class ImageRootError extends Error {}

/**
 * Refuse a root inside a build output, for the same reason SNAPSHOT_ROOT does:
 * the default is relative, and `.next/standalone` is a complete second app
 * whose cwd is itself. A server started there would grade against an image
 * tree nobody built. See lib/course/snapshot.ts.
 */
function assertRealRoot(dir: string): string {
  if (dir.split(path.sep).includes(".next")) {
    throw new ImageRootError(
      `GRADER_IMAGE_ROOT resolved inside a build output: ${dir}. ` +
        "Set GRADER_IMAGE_ROOT to an absolute path, or start the server from the repo root.",
    );
  }
  return dir;
}

export const IMAGE_ROOT = assertRealRoot(
  path.resolve(/*turbopackIgnore: true*/ process.env.GRADER_IMAGE_ROOT ?? "./data/images"),
);

/**
 * One directory per image name. Registry punctuation is flattened, so
 * `agent-tutor/grader-ngrx-signals:20` lives at
 * `agent-tutor_grader-ngrx-signals_20`.
 */
export function imageDirName(image: string): string {
  return image.replace(/[^A-Za-z0-9._-]/g, "_");
}

export function imageLayoutDir(image: string): string {
  return path.join(IMAGE_ROOT, imageDirName(image));
}

/** The layout directory for this image, if one has been built here. */
export function localImageLayout(image: string): string | null {
  const dir = imageLayoutDir(image);
  return existsSync(path.join(dir, "index.json")) ? dir : null;
}
