/**
 * One HTTP byte range, for media the browser seeks in. Audio elements ask for
 * `bytes=N-` when the learner drags the playhead, and some browsers will not
 * seek at all in a file served without range support.
 *
 * Only a single range: a player never asks for several at once, and serving
 * multipart/byteranges for one would be code with no caller.
 */
export type ByteRange = { start: number; end: number } | "unsatisfiable" | null;

/** Null: no usable Range header, serve the whole file. `end` is inclusive. */
export function parseRange(header: string | null, size: number): ByteRange {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return null;
  if (size === 0) return "unsatisfiable";
  let start: number;
  let end: number;
  if (!m[1]) {
    // `bytes=-500`: the last 500 bytes.
    const suffix = Number(m[2]);
    if (suffix === 0) return "unsatisfiable";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  if (start >= size || end < start) return "unsatisfiable";
  return { start, end };
}
