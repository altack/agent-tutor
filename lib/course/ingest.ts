/**
 * Source ingestion — turning what a creator brings into text the builder reads.
 *
 * This is the platform's most dangerous input path, and not for the reason it
 * first appears. Prompt injection (§15.3) is handled downstream by the builder,
 * which treats source text as data. The danger *here* is that we make an
 * outbound HTTP request to an address a stranger chose, from inside our own
 * network — server-side request forgery. On a cloud host that reaches the
 * instance metadata endpoint and hands out credentials; on any host it reaches
 * whatever else is on localhost.
 *
 * So the URL path is written defensively:
 *
 *   - http/https only, no file:, gopher:, or data:
 *   - every resolved IP checked against private, loopback, link-local and
 *     carrier-grade ranges — not just the hostname, which proves nothing
 *   - redirects followed BY HAND, re-checking each hop, because a public
 *     hostname is free to redirect to 169.254.169.254
 *   - hard caps on time and bytes, enforced while streaming rather than after
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { PDF_LIMITS, PdfError, readPdf } from "./pdf-source";
import { IMAGE_LIMITS, imageToken, normaliseImage, type SourceImageFile } from "./source-images";

export const INGEST_LIMITS = {
  maxBytes: 2 * 1024 * 1024,
  timeoutMs: 15_000,
  maxRedirects: 4,
  /** One picture a page or a markdown file links to. */
  maxImageBytes: 8 * 1024 * 1024,
  /** Pictures fetched for one source; the rest are dropped from its text. */
  maxImageFetches: 24,
  /** Pages that pasted notes or markdown files link to, read one level deep. */
  maxLinkedPages: 20,
  /** Time to read them all in; links not started by then are skipped. */
  linkedPagesMs: 90_000,
};

export class IngestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IngestError";
  }
}

// --- Address safety ---------------------------------------------------------

function ipv4Blocked(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true; // unparseable is not provably safe
  }
  const [a = 0, b = 0] = p;
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // private
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local — cloud metadata lives here
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 192 && b === 0) return true; // IETF protocol assignments
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a >= 224) return true; // multicast and reserved
  return false;
}

function ipv6Blocked(ip: string): boolean {
  const s = ip.toLowerCase().split("%")[0]!; // drop any zone index
  if (s === "::" || s === "::1") return true;
  // IPv4-mapped and IPv4-compatible forms smuggle v4 addresses through v6.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s) ?? /^::(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (mapped) return ipv4Blocked(mapped[1]!);
  if (/^f[cd]/.test(s)) return true; // fc00::/7 unique local
  if (/^fe[89ab]/.test(s)) return true; // fe80::/10 link-local
  if (/^ff/.test(s)) return true; // multicast
  return false;
}

/** True when an address must not be contacted. Unknown shapes are blocked. */
export function isBlockedAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return ipv4Blocked(ip);
  if (version === 6) return ipv6Blocked(ip);
  return true;
}

async function assertPublicHost(hostname: string): Promise<void> {
  await publicAddresses(hostname);
}

/**
 * Every address a host resolves to, once all of them are checked public.
 * Throws otherwise. A repository clone pins the connection to one of these,
 * so the name can't be re-resolved somewhere private between the check and
 * the connection.
 */
export async function publicAddresses(hostname: string): Promise<string[]> {
  // A literal IP needs no lookup, and must not get one — that would let a
  // hostname-shaped string skip the check.
  if (isIP(hostname)) {
    if (isBlockedAddress(hostname)) {
      throw new IngestError(`can't fetch private addresses (${hostname})`);
    }
    return [hostname];
  }

  let records: { address: string }[];
  try {
    records = await lookup(hostname, { all: true });
  } catch {
    throw new IngestError(`could not resolve ${hostname}`);
  }
  if (records.length === 0) throw new IngestError(`${hostname} resolved to nothing`);

  // ALL of them. A hostname that resolves to one public and one private
  // address is a rebinding attack waiting for the second connection.
  for (const r of records) {
    if (isBlockedAddress(r.address)) {
      throw new IngestError(
        `${hostname} resolves to a private address (${r.address}) and will not be fetched`,
      );
    }
  }
  return records.map((r) => r.address);
}

// --- HTML to text -----------------------------------------------------------

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘",
  ldquo: "“", rdquo: "”",
};

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[String(name).toLowerCase()] ?? m);
}

/**
 * Reduce an HTML page to something worth teaching from.
 *
 * Deliberately not a full parser: the builder needs prose and code, not a DOM.
 * Headings, list items and code blocks survive as markdown because the lesson
 * writer uses them for structure; everything else becomes paragraphs.
 */
export function htmlToText(html: string): string {
  let s = html;

  // Anything non-content goes first, with its contents.
  s = s.replace(/<(script|style|noscript|svg|nav|footer|header|form)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
  s = s.replace(/<!--[\s\S]*?-->/g, " ");

  // Prefer the main content region when the page marks one.
  const main = /<(?:main|article)\b[^>]*>([\s\S]*?)<\/(?:main|article)>/i.exec(s);
  if (main?.[1] && main[1].length > 500) s = main[1];

  s = s.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, body) => {
    const code = String(body).replace(/<[^>]+>/g, "");
    return `\n\n\`\`\`\n${decodeEntities(code).trim()}\n\`\`\`\n\n`;
  });
  // Pictures stay, as markdown images, each a paragraph of its own; the
  // source is resolved against the page's address and fetched later.
  s = s.replace(/<img\b[^>]*>/gi, (tag) => {
    const attr = (name: string) =>
      new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag)?.slice(2).find((v) => v !== undefined);
    const src = attr("data-src") || attr("src") || largestFromSrcset(attr("srcset") ?? "");
    if (!src) return " ";
    const alt = decodeEntities(attr("alt") ?? "").replace(/[\[\]\n]/g, " ").trim();
    return `\n\n![${alt}](${src.trim().replace(/[()\s]/g, encodeURIComponent)})\n\n`;
  });
  s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, body) =>
    `\`${String(body).replace(/<[^>]+>/g, "")}\``,
  );
  s = s.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level, body) => {
    const text = String(body).replace(/<[^>]+>/g, "").trim();
    return text ? `\n\n${"#".repeat(Number(level))} ${text}\n\n` : "";
  });
  s = s.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, body) => {
    const text = String(body).replace(/<[^>]+>/g, "").trim();
    return text ? `\n- ${text}` : "";
  });
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|section|tr|table|ul|ol|blockquote|figure|figcaption)>/gi, "\n\n");

  s = s.replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);

  return s
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The widest candidate in a `srcset`, or the last when none gives a width. */
function largestFromSrcset(srcset: string): string | undefined {
  const candidates = srcset
    .split(",")
    .map((c) => c.trim().split(/\s+/))
    .filter((c) => c[0]);
  if (!candidates.length) return undefined;
  const width = (c: string[]) => Number(/^(\d+)w$/.exec(c[1] ?? "")?.[1] ?? 0);
  return candidates.reduce((a, b) => (width(b) >= width(a) ? b : a))[0];
}

function titleFrom(html: string, url: string): string {
  const og = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html);
  const t = og?.[1] ?? /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const clean = t ? decodeEntities(t).replace(/\s+/g, " ").trim() : "";
  if (clean) return clean.slice(0, 200);
  try {
    return new URL(url).hostname;
  } catch {
    return "Fetched page";
  }
}

// --- Fetching ---------------------------------------------------------------

export interface IngestedSource {
  title: string;
  text: string;
  finalUrl: string;
  bytes: number;
  /** What it is, as `course_sources.type` records it. */
  type: "url" | "markdown" | "pdf" | "image";
  /** Pictures kept from it, each with a token in `text` where it sat. */
  images: SourceImageFile[];
  /** A few words for the creator: "12 pages, 7 figures". */
  summary: string;
  /** Pictures it links to that couldn't be fetched (error, refused, too big). */
  unreached?: number;
}

/** Read at most `maxBytes`, and stop pulling once past it rather than buffering it all. */
async function readCapped(res: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > maxBytes) {
    throw new IngestError(
      `source is ${Math.round(declared / 1024)} KB, over the ${Math.round(maxBytes / 1024)} KB limit`,
    );
  }
  if (!res.body) return Buffer.alloc(0);

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      throw new IngestError(
        `source exceeds the ${Math.round(maxBytes / 1024)} KB limit`,
      );
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * GET a public address, following redirects by hand and re-checking every
 * hop (see the top of this file). Returns the body, capped, and where it
 * finally came from.
 */
async function guardedFetch(
  url: URL,
  opts: {
    accept: string;
    maxBytes: number;
    timeoutMs?: number;
    /** Checked on the final response's content type, before its body is read. */
    allow?: (type: string) => boolean;
  },
): Promise<{ body: Buffer; type: string; finalUrl: URL }> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new IngestError("only http and https URLs can be fetched");
  }
  const controller = new AbortController();
  const timeoutMs = opts.timeoutMs ?? INGEST_LIMITS.timeoutMs;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let current = url;
    for (let hop = 0; hop <= INGEST_LIMITS.maxRedirects; hop++) {
      // Re-checked on EVERY hop: a public host may redirect anywhere.
      await assertPublicHost(current.hostname);

      const res = await fetch(current, {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          // Say who we are; some sites serve better markup for it than for a
          // blank user agent, and it is the honest thing to do.
          "User-Agent": "AgentTutor/0.1 (course source ingestion)",
          Accept: opts.accept,
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) throw new IngestError(`redirect from ${current.hostname} with no target`);
        current = new URL(location, current);
        if (current.protocol !== "http:" && current.protocol !== "https:") {
          throw new IngestError("redirect left http(s)");
        }
        continue;
      }
      if (!res.ok) throw new IngestError(`${current.hostname} returned ${res.status}`);

      const type = (res.headers.get("content-type") ?? "").toLowerCase();
      if (opts.allow && !opts.allow(type)) {
        await res.body?.cancel().catch(() => undefined);
        throw new IngestError(`unsupported content type: ${type.split(";")[0] || "none"}`);
      }
      return { body: await readCapped(res, opts.maxBytes), type, finalUrl: current };
    }
    throw new IngestError(`too many redirects (limit ${INGEST_LIMITS.maxRedirects})`);
  } catch (err) {
    if (err instanceof IngestError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new IngestError(`fetch took longer than ${timeoutMs / 1000}s`);
    }
    throw new IngestError(`could not fetch: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

const RASTER = /^image\/(png|jpe?g|webp|gif)\b/;

/** A markdown image in source text that is not one of ours yet. */
const MD_IMAGE = /!\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"\n]*")?\s*\)/g;

/**
 * Fetch the pictures a text links to and swap each link for a token; a
 * picture that cannot be had (private address, too big, not a raster image,
 * an icon) leaves nothing behind; the ones whose fetch failed are counted in
 * `unreached`, so the creator hears about them. Links inside code fences are text, not
 * pictures, and stay as written. SVG is skipped: rasterising someone else's
 * SVG means running a renderer on markup a stranger wrote, for little gain.
 */
export async function resolveImages(
  text: string,
  base: URL | null,
): Promise<{ text: string; images: SourceImageFile[]; unreached: number }> {
  const images: SourceImageFile[] = [];
  const byUrl = new Map<string, Promise<string | null>>();
  let fetches = 0;
  let unreached = 0;

  const fetchOne = async (raw: string): Promise<string | null> => {
    if (images.length >= IMAGE_LIMITS.perSource) return null;
    let bytes: Buffer;
    if (raw.startsWith("data:")) {
      const m = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([a-z0-9+/=]+)$/i.exec(raw);
      if (!m || m[2]!.length > INGEST_LIMITS.maxImageBytes * 1.4) return null;
      bytes = Buffer.from(m[2]!, "base64");
    } else {
      let url: URL;
      try {
        url = base ? new URL(raw, base) : new URL(raw);
      } catch {
        return null;
      }
      if (fetches++ >= INGEST_LIMITS.maxImageFetches) return null;
      try {
        const got = await guardedFetch(url, {
          accept: "image/png,image/jpeg,image/webp,image/gif;q=0.8",
          maxBytes: INGEST_LIMITS.maxImageBytes,
          timeoutMs: 10_000,
        });
        if (!RASTER.test(got.type)) return null;
        bytes = got.body;
      } catch {
        unreached++;
        return null;
      }
    }
    const img = await normaliseImage(bytes);
    if (!img) return null;
    if (!images.some((i) => i.id === img.id)) images.push(img);
    return img.id;
  };

  // Code fences are left alone: a lesson about markdown quotes image syntax.
  const parts = text.split(/(^```[\s\S]*?^```[ \t]*$)/m);
  for (let i = 0; i < parts.length; i += 2) {
    for (const m of parts[i]!.matchAll(MD_IMAGE)) {
      const raw = m[2]!;
      if (raw.startsWith("source-image:")) continue;
      if (!byUrl.has(raw)) byUrl.set(raw, fetchOne(raw));
    }
  }
  const ids = new Map<string, string | null>();
  for (const [raw, p] of byUrl) ids.set(raw, await p);

  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i]!.replace(MD_IMAGE, (whole, alt: string, raw: string) => {
      if (raw.startsWith("source-image:")) return whole;
      const id = ids.get(raw);
      return id ? imageToken(id, alt) : "";
    });
  }
  return { text: parts.join("").replace(/\n{3,}/g, "\n\n").trim(), images, unreached };
}

const figures = (n: number) => (n === 1 ? "1 figure" : `${n} figures`);

/**
 * Read a public page or PDF as text. `pictures: false` drops the pictures a
 * page shows instead of fetching them: the review's web lookup reads pages
 * for their words only.
 */
export async function ingestUrl(rawUrl: string, opts: { pictures?: boolean } = {}): Promise<IngestedSource> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new IngestError("that's not a valid URL");
  }

  const got = await guardedFetch(url, {
    accept: "text/html,text/markdown,text/plain;q=0.9,application/pdf;q=0.8,*/*;q=0.5",
    maxBytes: PDF_LIMITS.maxBytes,
    // A zip or a video is refused on its headers, not after 30 MB of it.
    allow: (t) => !t || /text\/|json|xml|application\/pdf|octet-stream/.test(t),
  });
  const { type, finalUrl } = got;
  const name = finalUrl.pathname.split("/").pop() || finalUrl.hostname;

  if (type.includes("application/pdf") || got.body.subarray(0, 5).toString("latin1") === "%PDF-") {
    const pdf = await readPdfOrExplain(got.body);
    return {
      title: decodeURIComponent(name),
      text: pdf.text,
      finalUrl: finalUrl.href,
      bytes: got.body.byteLength,
      type: "pdf",
      images: pdf.images,
      summary: `${pdf.pages} pages, ${figures(pdf.images.length)}`,
    };
  }
  if (type && !type.includes("text/") && !type.includes("json") && !type.includes("xml")) {
    throw new IngestError(`unsupported content type: ${type.split(";")[0]}`);
  }
  if (got.body.byteLength > INGEST_LIMITS.maxBytes) {
    throw new IngestError(`source exceeds the ${Math.round(INGEST_LIMITS.maxBytes / 1024)} KB limit`);
  }

  const body = new TextDecoder("utf-8").decode(got.body);
  const isHtml = type.includes("html") || /^\s*<(!doctype|html)/i.test(body);
  const plain = isHtml ? htmlToText(body) : body.trim();
  const resolved =
    opts.pictures === false
      ? { text: plain.replace(/!\[[^\]]*\]\([^)]*\)/g, ""), images: [], unreached: 0 }
      : await resolveImages(plain, finalUrl);

  if (resolved.text.replace(/!\[[^\]]*\]\([^)]*\)/g, "").length < 200) {
    throw new IngestError(
      "that page had almost no readable text — it may need JavaScript to render",
    );
  }

  return {
    // A markdown page names itself in its first heading, not its address.
    title: isHtml ? titleFrom(body, finalUrl.href) : (body.match(/^#\s+(.+?)\s*#*\s*$/m)?.[1] ?? name),
    text: resolved.text,
    finalUrl: finalUrl.href,
    bytes: body.length,
    type: "url",
    unreached: resolved.unreached,
    images: resolved.images,
    summary: resolved.images.length ? figures(resolved.images.length) : "",
  };
}

// --- Linked pages ------------------------------------------------------------

/** Links that are files rather than pages: pictures come in as pictures. */
const NOT_A_PAGE = /\.(png|jpe?g|gif|webp|svg|ico|bmp|tiff?|zip|gz|tgz|tar|7z|rar|exe|msi|dmg|pkg|deb|rpm|iso|bin|mp[34]|mov|avi|mkv|webm|wav|ogg|woff2?|ttf|otf|css|js)$/i;

/** A URL found in prose loses the punctuation that ended its sentence. */
function trimUrl(raw: string): string {
  let s = raw;
  const count = (c: string) => s.split(c).length - 1;
  for (;;) {
    const last = s.at(-1) ?? "";
    if (".,;:!?*_'\"".includes(last) && last) s = s.slice(0, -1);
    else if (last === ")" && count("(") < count(")")) s = s.slice(0, -1);
    else return s;
  }
}

/**
 * The web pages a text links to, in order and once each: markdown links,
 * autolinks and bare URLs. Pictures, files, code and in-page anchors are not
 * pages, and a link's #fragment is dropped.
 */
export function pageLinks(text: string): string[] {
  const prose = text
    .replace(/^```[\s\S]*?^```[ \t]*$/gm, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(MD_IMAGE, " ");
  const out: string[] = [];
  for (const m of prose.matchAll(/https?:\/\/[^\s<>"'`\]]+/gi)) {
    let url: URL;
    try {
      url = new URL(trimUrl(m[0]));
    } catch {
      continue;
    }
    url.hash = "";
    if (NOT_A_PAGE.test(url.pathname)) continue;
    if (!out.includes(url.href)) out.push(url.href);
  }
  return out;
}

/**
 * Read several pages: the ones the creator typed, or the ones their notes
 * link to (one level deep: what those pages link to is not followed). A few
 * at a time, at most `limit`, and none started after the deadline; each one
 * fails on its own.
 */
export async function readPages(
  urls: string[],
  opts: { limit?: number; deadlineMs?: number; concurrency?: number } = {},
): Promise<{
  pages: { url: string; page: IngestedSource }[];
  skipped: { url: string; why: string }[];
  notRead: number;
}> {
  const limit = opts.limit ?? INGEST_LIMITS.maxLinkedPages;
  const until = Date.now() + (opts.deadlineMs ?? INGEST_LIMITS.linkedPagesMs);
  const todo = urls.slice(0, limit);
  const pages: { url: string; page: IngestedSource }[] = [];
  const skipped: { url: string; why: string }[] = [];
  let next = 0;
  let late = 0;
  const worker = async () => {
    while (next < todo.length) {
      const url = todo[next++]!;
      if (Date.now() > until) {
        late++;
        continue;
      }
      try {
        pages.push({ url, page: await ingestUrl(url) });
      } catch (err) {
        skipped.push({ url, why: err instanceof IngestError ? err.message : "couldn't be read" });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 4, todo.length) }, worker));
  // Back in link order, so the sources list reads like the notes did.
  pages.sort((a, b) => todo.indexOf(a.url) - todo.indexOf(b.url));
  skipped.sort((a, b) => todo.indexOf(a.url) - todo.indexOf(b.url));
  return { pages, skipped, notRead: urls.length - todo.length + late };
}

async function readPdfOrExplain(bytes: Buffer) {
  try {
    return await readPdf(bytes);
  } catch (err) {
    if (err instanceof PdfError) throw new IngestError(`This PDF can't be used: ${err.message}.`);
    throw err;
  }
}

// --- Uploaded files ---------------------------------------------------------

const TEXT_EXTENSIONS = new Set([
  "md", "markdown", "txt", "rst", "adoc", "org",
  "ts", "tsx", "js", "jsx", "py", "rb", "go", "rs", "java", "kt", "cs",
  "sql", "sh", "yml", "yaml", "json", "toml", "html", "css",
]);
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);

const extension = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

export function isSupportedUpload(filename: string): boolean {
  const ext = extension(filename);
  return TEXT_EXTENSIONS.has(ext) || IMAGE_EXTENSIONS.has(ext) || ext === "pdf";
}

/** The file input's `accept`, kept beside the list it mirrors. */
export const UPLOAD_ACCEPT = [...TEXT_EXTENSIONS, ...IMAGE_EXTENSIONS, "pdf"].map((e) => `.${e}`).join(",");

/**
 * Accept an uploaded file: text and code as they are, a PDF read with its
 * figures, a picture as a source of its own (a whiteboard photo, a diagram
 * exported from a drawing tool), which the builder then reads by looking.
 */
export async function ingestFile(file: File): Promise<IngestedSource> {
  const name = file.name || "upload";
  const ext = extension(name);
  if (!isSupportedUpload(name)) {
    throw new IngestError(`unsupported file type: ${ext || "unknown"}`);
  }

  if (ext === "pdf") {
    if (file.size > PDF_LIMITS.maxBytes) {
      throw new IngestError(`it's ${Math.round(file.size / 1024 / 1024)} MB; PDFs can be up to ${PDF_LIMITS.maxBytes / 1024 / 1024} MB`);
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const pdf = await readPdfOrExplain(bytes);
    return {
      title: name,
      text: pdf.text,
      finalUrl: name,
      bytes: bytes.byteLength,
      type: "pdf",
      images: pdf.images,
      summary: `${pdf.pages} pages, ${figures(pdf.images.length)}`,
    };
  }

  if (IMAGE_EXTENSIONS.has(ext)) {
    if (file.size > INGEST_LIMITS.maxImageBytes) {
      throw new IngestError(`it's ${Math.round(file.size / 1024 / 1024)} MB; pictures can be up to ${INGEST_LIMITS.maxImageBytes / 1024 / 1024} MB`);
    }
    const img = await normaliseImage(Buffer.from(await file.arrayBuffer()));
    if (!img) throw new IngestError("that picture couldn't be read, or it's too small to teach from");
    return {
      title: name,
      text: `# ${name}\n\n${imageToken(img.id, name)}\n`,
      finalUrl: name,
      bytes: file.size,
      type: "image",
      images: [img],
      summary: "1 picture",
    };
  }

  if (file.size > INGEST_LIMITS.maxBytes) {
    throw new IngestError(
      `file is ${Math.round(file.size / 1024)} KB, over the ${Math.round(INGEST_LIMITS.maxBytes / 1024)} KB limit`,
    );
  }

  const raw = (await file.text()).trim();
  if (raw.length < 20) throw new IngestError("that file is empty");

  // Pictures a markdown file links to on the web come in with it; a relative
  // path points into a folder that was not uploaded, and is dropped.
  const resolved = ["md", "markdown"].includes(ext)
    ? await resolveImages(raw, null)
    : { text: raw, images: [], unreached: 0 };

  return {
    title: name,
    text: resolved.text,
    finalUrl: name,
    bytes: raw.length,
    type: "markdown",
    images: resolved.images,
    unreached: resolved.unreached,
    summary: resolved.images.length ? figures(resolved.images.length) : "",
  };
}
