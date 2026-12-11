/**
 * Pictures that arrive with a source: a PDF's figures, a web page's images,
 * an uploaded diagram.
 *
 * The source text keeps one token where each picture sat, so the builder knows
 * which paragraph and caption surround it:
 *
 *   ![alt as the source gave it](source-image:3f9a0c1b2d4e5f60 "page 12")
 *
 * The pixels live beside the text, normalised once on the way in: upright,
 * no larger than a lesson shows, metadata stripped (a phone photo's GPS
 * position has no business in a course), WebP. The name is the hash of the
 * normalised bytes, so the same picture arriving twice is stored once.
 *
 * Client-safe parts only at the top; `normaliseImage` pulls in sharp.
 */

/** A token in source text: alt, id, and an optional note such as "page 12". */
export const IMAGE_TOKEN = /!\[([^\]\n]*)\]\(source-image:([a-f0-9]{16})(?:\s+"([^"\n]*)")?\)/g;

export interface ImageRef {
  id: string;
  alt: string;
  note: string;
  /** Character offset of the token in the text. */
  at: number;
  /** The whole token, as it appears. */
  token: string;
}

export function imageToken(id: string, alt = "", note = ""): string {
  const a = alt.replace(/[[\]\n]/g, " ").trim().slice(0, 200);
  const n = note.replace(/["\n]/g, "'").trim().slice(0, 80);
  return `![${a}](source-image:${id}${n ? ` "${n}"` : ""})`;
}

/** Every image token in a text, in order. */
export function imageRefs(text: string): ImageRef[] {
  return Array.from(text.matchAll(IMAGE_TOKEN), (m) => ({
    id: m[2]!,
    alt: m[1] ?? "",
    note: m[3] ?? "",
    at: m.index ?? 0,
    token: m[0],
  }));
}

/** A picture ready to be written next to its source. */
export interface SourceImageFile {
  id: string;
  bytes: Buffer;
  width: number;
  height: number;
}

/** The file an image id is stored under, in the course's `images/` folder. */
export const imageFileName = (id: string) => `${id}.webp`;

/** Limits on what is kept. Below the minimum it is an icon or a bullet. */
export const IMAGE_LIMITS = {
  /** Longest edge after normalising: enough for a lesson column at 2x. */
  maxEdge: 1600,
  minWidth: 80,
  minHeight: 50,
  /** Refuses decompression bombs before they are decoded. */
  maxInputPixels: 40_000_000,
  /** Most pictures one source keeps; past this the text still comes in. */
  perSource: 60,
};

/**
 * Upright, bounded, stripped, WebP; null for something too small to teach
 * from or that will not decode. Lossless for flat images (diagrams, charts,
 * screenshots), where WebP's lossy mode smears thin lines and small labels.
 */
export async function normaliseImage(input: Buffer): Promise<SourceImageFile | null> {
  const { default: sharp } = await import("sharp");
  const { createHash } = await import("node:crypto");
  try {
    const img = sharp(input, { limitInputPixels: IMAGE_LIMITS.maxInputPixels, animated: false }).autoOrient();
    const meta = await img.metadata();
    const w = meta.autoOrient?.width ?? meta.width ?? 0;
    const h = meta.autoOrient?.height ?? meta.height ?? 0;
    if (w < IMAGE_LIMITS.minWidth || h < IMAGE_LIMITS.minHeight) return null;
    const photo = meta.format === "jpeg";
    const { data, info } = await img
      .resize({ width: IMAGE_LIMITS.maxEdge, height: IMAGE_LIMITS.maxEdge, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .webp(photo ? { quality: 86 } : { lossless: true })
      .toBuffer({ resolveWithObject: true });
    const id = createHash("sha256").update(data).digest("hex").slice(0, 16);
    return { id, bytes: data, width: info.width, height: info.height };
  } catch {
    return null;
  }
}
