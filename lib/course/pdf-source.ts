/**
 * A PDF as a source: its text in reading order, with its figures kept.
 *
 * LiteParse (PDFium underneath) does the reading, locally and without OCR:
 * a born-digital PDF has its text, and OCR on one only adds time. Two kinds of
 * figure come out of it differently:
 *
 *   - **Embedded pictures** (a screenshot, a chart pasted as an image) arrive
 *     as image bytes with their page and box, and the markdown already holds a
 *     placeholder for each where it sat in the reading order.
 *   - **Drawn figures** (a diagram made of boxes and arrows, which is how most
 *     architecture drawings reach a PDF) have no image at all: just vector
 *     shapes, and their labels scattered through the text as loose lines.
 *     Those are found here from the shapes, cropped from a rendered page, and
 *     put in the text in place of their stray labels.
 *
 * The vision pass in the builder decides later what each picture shows and
 * whether it teaches anything; this module only finds them, generously.
 */
import type { LayoutBlock, ParsedPage, Rect, TextItem, VectorShape } from "@llamaindex/liteparse";
import { IMAGE_LIMITS, imageToken, normaliseImage, type SourceImageFile } from "./source-images";

export const PDF_LIMITS = {
  maxBytes: 30 * 1024 * 1024,
  maxPages: 400,
  /** Render resolution for cropping drawn figures. */
  dpi: 200,
};

export class PdfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfError";
  }
}

export interface ReadPdf {
  text: string;
  images: SourceImageFile[];
  pages: number;
}

// --- Finding drawn figures (pure) -------------------------------------------

const area = (r: Rect) => r.width * r.height;
const right = (r: Rect) => r.x + r.width;
const bottom = (r: Rect) => r.y + r.height;

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(right(a), right(b)) - x, height: Math.max(bottom(a), bottom(b)) - y };
}

function near(a: Rect, b: Rect, gap: number): boolean {
  return a.x - gap <= right(b) && b.x - gap <= right(a) && a.y - gap <= bottom(b) && b.y - gap <= bottom(a);
}

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(right(a), right(b)) - Math.max(a.x, b.x);
  const h = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

const centreIn = (r: Rect, box: Rect) =>
  r.x + r.width / 2 >= box.x && r.x + r.width / 2 <= right(box) && r.y + r.height / 2 >= box.y && r.y + r.height / 2 <= bottom(box);

/** Smallest drawn figure worth a crop, in points (1/72 inch). */
const MIN_FIGURE = { width: 120, height: 36 };
/** Shapes this close join one figure. */
const JOIN_GAP = 24;

/**
 * The regions of a page that hold a drawn figure, in page points.
 *
 * Shapes are clustered by proximity. What is left out on purpose: hairlines
 * (rules, underlines, table borders), page-sized fills (backgrounds), small
 * clusters (bullets, a logo, an icon), and clusters that are really a table, a
 * code block or a boxed paragraph, which the text already carries in full.
 */
export function drawnFigureRegions(page: Pick<ParsedPage, "width" | "height" | "blocks" | "vectorGraphics">): Rect[] {
  const shapes: VectorShape[] = page.vectorGraphics?.shapes ?? [];
  const pageArea = page.width * page.height;
  // Hairlines stay in: an arrow between two boxes is one, and without it the
  // boxes it connects fall into separate clusters. Long ones go (a rule under
  // a heading, a page border), and they never count towards a figure.
  const hairline = (b: Rect) => b.width < 2 || b.height < 2;
  const marks = shapes
    .map((s) => s.bbox)
    .filter((b) => area(b) < pageArea * 0.8)
    .filter((b) => !hairline(b) || (b.width < page.width * 0.6 && b.height < page.height * 0.6));

  // Single-link clustering; a page has tens of shapes, not thousands, and a
  // path-heavy one is capped rather than allowed to go quadratic.
  const clusters: { box: Rect; n: number }[] = [];
  for (const m of marks.slice(0, 2_000)) {
    let cur = { box: { ...m }, n: hairline(m) ? 0 : 1 };
    // A grown cluster may now reach ones it missed before: fold until stable.
    for (let merged = true; merged; ) {
      merged = false;
      for (let i = clusters.length - 1; i >= 0; i--) {
        const other = clusters[i]!;
        if (!near(cur.box, other.box, JOIN_GAP)) continue;
        cur = { box: union(cur.box, other.box), n: cur.n + other.n };
        clusters.splice(i, 1);
        merged = true;
      }
    }
    clusters.push(cur);
  }

  const blocks: LayoutBlock[] = page.blocks ?? [];
  const solid = blocks.filter((b) => b.bbox && (b.kind === "table" || b.kind === "code" || b.kind === "grid_fallback"));
  const prose = blocks.filter((b) => b.bbox && b.kind === "paragraph" && (b.text?.length ?? 0) > 160);

  return clusters
    .filter((c) => c.n >= 3 && c.box.width >= MIN_FIGURE.width && c.box.height >= MIN_FIGURE.height)
    .filter((c) => !solid.some((b) => overlap(c.box, b.bbox!) > area(c.box) * 0.4))
    .filter((c) => !prose.some((b) => centreIn(b.bbox!, c.box)))
    .map((c) => c.box);
}

/**
 * A region grown to take in the labels that sit on or just outside its
 * shapes (a box's title often overhangs the box), then padded.
 */
export function withLabels(region: Rect, items: Pick<TextItem, "x" | "y" | "width" | "height" | "text">[]): Rect {
  const reach: Rect = { x: region.x - 12, y: region.y - 12, width: region.width + 24, height: region.height + 24 };
  let box = region;
  for (const t of items) {
    if (t.text.trim().length === 0 || t.text.length > 60) continue;
    if (centreIn(t, reach)) box = union(box, t);
  }
  const pad = 6;
  return { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 };
}

const plain = (s: string) => s.replace(/[*_`\\]/g, "").replace(/\s+/g, " ").trim();

/**
 * A page's markdown with each drawn figure's stray labels taken out and one
 * image token put where the first of them was. Labels go because, cut loose
 * from the drawing, "Order API orders queue" reads as a sentence that was
 * never written; the vision pass reads them back off the picture.
 */
export function placeFigures(
  markdown: string,
  blocks: LayoutBlock[],
  figures: { region: Rect; token: string }[],
): string {
  const paras = markdown.split(/\n{2,}/);
  const out = [...paras];
  for (const f of figures) {
    const labels = new Set(
      blocks
        .filter((b) => b.bbox && b.text && b.kind !== "figure" && centreIn(b.bbox, f.region) && b.text.length <= 200)
        .map((b) => plain(b.text!)),
    );
    let placed = false;
    for (let i = 0; i < out.length; i++) {
      if (!labels.has(plain(out[i]!.replace(/^#+\s*/, "")))) continue;
      out[i] = placed ? "" : f.token;
      placed = true;
    }
    if (!placed) {
      // No label landed as a paragraph of its own: place the figure before
      // the first block that starts below it, as the reader would meet it.
      const after = blocks.find((b) => b.bbox && b.text && b.bbox.y >= bottom(f.region));
      const at = after ? out.findIndex((p) => plain(p.replace(/^#+\s*/, "")) === plain(after.text!)) : -1;
      if (at >= 0) out.splice(at, 0, f.token);
      else out.push(f.token);
    }
  }
  return out.filter((p) => p !== "").join("\n\n");
}

// --- Reading a file ----------------------------------------------------------

/** `![](img_p2_1.png)` and its relatives, as LiteParse writes them. */
const PLACEHOLDER = /!\[[^\]\n]*\]\((?:img|image)_(p\d+_\d+)\.[a-z]+\)/g;

/**
 * Read a PDF. Throws PdfError with a sentence a creator can act on: a scan
 * with no text, a password, a file that is not a PDF at all.
 */
export async function readPdf(bytes: Buffer): Promise<ReadPdf> {
  if (bytes.byteLength > PDF_LIMITS.maxBytes) {
    throw new PdfError(`it's ${Math.round(bytes.byteLength / 1024 / 1024)} MB; PDFs can be up to ${PDF_LIMITS.maxBytes / 1024 / 1024} MB`);
  }
  if (bytes.subarray(0, 1024).indexOf("%PDF-") === -1) throw new PdfError("that file isn't a PDF");

  const { LiteParse } = await import("@llamaindex/liteparse");
  const parser = new LiteParse({
    ocrEnabled: false,
    outputFormat: "markdown",
    extractImages: true,
    extractBlocks: true,
    extractVectorGraphics: true,
    continueOnPageError: true,
    maxPages: PDF_LIMITS.maxPages,
    dpi: PDF_LIMITS.dpi,
    quiet: true,
  });

  let result;
  try {
    result = await parser.parse(bytes);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/password/i.test(msg)) throw new PdfError("it's password-protected. Remove the password and upload it again");
    throw new PdfError("it couldn't be read as a PDF");
  }

  const words = result.text.replace(/\s+/g, " ").trim().length;
  if (words < 200) {
    throw new PdfError(
      result.totalPages > 0
        ? "it has no text layer (a scanned document?). Scans aren't supported yet"
        : "it has no pages",
    );
  }

  const images: SourceImageFile[] = [];
  const seen = new Set<string>();
  const keep = (img: SourceImageFile | null): string | null => {
    if (!img || images.length >= IMAGE_LIMITS.perSource) return null;
    if (!seen.has(img.id)) {
      seen.add(img.id);
      images.push(img);
    }
    return img.id;
  };

  const { default: sharp } = await import("sharp");
  const scale = PDF_LIMITS.dpi / 72;

  // Embedded pictures. The bytes PDFium hands back can be the picture at its
  // printed size rather than its own, which leaves a chart's labels a few
  // pixels high; those are cut from a page render instead. Duplicates point
  // at the first copy; small ones (icons, bullets) go with their placeholder.
  const byId = new Map(result.images.map((im) => [im.id, im]));
  const embedded: { id: string; page: number; bytes?: Buffer; crop?: Rect }[] = [];
  for (const im of result.images) {
    const canonical = im.duplicateOf ? byId.get(im.duplicateOf) ?? im : im;
    if (canonical.bbox.width < 40 || canonical.bbox.height < 30) continue;
    const decoded = canonical.bytes?.byteLength
      ? await sharp(canonical.bytes).metadata().then((m) => m.width ?? 0, () => 0)
      : 0;
    const wanted = Math.min(canonical.width, canonical.bbox.width * scale);
    embedded.push(
      decoded >= wanted * 0.9
        ? { id: im.id, page: im.page, bytes: canonical.bytes }
        : { id: im.id, page: canonical.page, crop: canonical.bbox },
    );
  }

  // Drawn figures: found per page, cropped from a render of that page.
  const regionsByPage = new Map<number, Rect[]>();
  for (const page of result.pages) {
    const regions = drawnFigureRegions(page).map((r) => withLabels(r, page.textItems));
    if (regions.length) regionsByPage.set(page.pageNum, regions);
  }
  const renderPages = new Set([...regionsByPage.keys(), ...embedded.filter((e) => e.crop).map((e) => e.page)]);
  const shots = renderPages.size
    ? await parser.screenshot(bytes, [...renderPages].sort((a, b) => a - b)).catch(() => [])
    : [];
  const cut = async (pageNum: number, r: Rect): Promise<string | null> => {
    const shot = shots.find((s) => s.pageNum === pageNum);
    if (!shot) return null;
    const left = Math.max(0, Math.floor(r.x * scale));
    const top = Math.max(0, Math.floor(r.y * scale));
    const width = Math.min(shot.width - left, Math.ceil(r.width * scale));
    const height = Math.min(shot.height - top, Math.ceil(r.height * scale));
    if (width <= 0 || height <= 0) return null;
    const crop = await sharp(shot.imageBuffer).extract({ left, top, width, height }).png().toBuffer().catch(() => null);
    return crop ? keep(await normaliseImage(crop)) : null;
  };

  const tokenFor = new Map<string, string>();
  for (const e of embedded) {
    const id = e.bytes ? keep(await normaliseImage(e.bytes)) : await cut(e.page, e.crop!);
    if (id) tokenFor.set(e.id, imageToken(id, "", `page ${e.page}`));
  }

  const pages: string[] = [];
  for (const page of result.pages) {
    let md = page.markdown.replace(PLACEHOLDER, (_, id: string) => tokenFor.get(id) ?? "");
    const figures: { region: Rect; token: string }[] = [];
    for (const region of regionsByPage.get(page.pageNum) ?? []) {
      const id = await cut(page.pageNum, region);
      if (id) figures.push({ region, token: imageToken(id, "", `page ${page.pageNum}`) });
    }
    if (figures.length) md = placeFigures(md, page.blocks ?? [], figures);
    pages.push(md.trim());
  }

  return {
    text: pages.filter(Boolean).join("\n\n").replace(/\n{3,}/g, "\n\n").trim(),
    images,
    pages: result.totalPages,
  };
}
