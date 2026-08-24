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

export const INGEST_LIMITS = {
  maxBytes: 2 * 1024 * 1024,
  timeoutMs: 15_000,
  maxRedirects: 4,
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
  // A literal IP needs no lookup, and must not get one — that would let a
  // hostname-shaped string skip the check.
  if (isIP(hostname)) {
    if (isBlockedAddress(hostname)) {
      throw new IngestError(`refusing to fetch a private address (${hostname})`);
    }
    return;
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
  s = s.replace(/<\/(p|div|section|tr|table|ul|ol|blockquote)>/gi, "\n\n");

  s = s.replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);

  return s
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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
}

/** Read at most `maxBytes`, and stop pulling once past it rather than buffering it all. */
async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > maxBytes) {
    throw new IngestError(
      `source is ${Math.round(declared / 1024)} KB, over the ${Math.round(maxBytes / 1024)} KB limit`,
    );
  }
  if (!res.body) return "";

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
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

export async function ingestUrl(rawUrl: string): Promise<IngestedSource> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new IngestError("that is not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new IngestError("only http and https URLs can be fetched");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), INGEST_LIMITS.timeoutMs);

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
          Accept: "text/html,text/markdown,text/plain;q=0.9,*/*;q=0.5",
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

      if (!res.ok) {
        throw new IngestError(`${current.hostname} returned ${res.status}`);
      }

      const type = (res.headers.get("content-type") ?? "").toLowerCase();
      if (type.includes("application/pdf")) {
        throw new IngestError(
          "PDF URLs are not supported yet — download it and paste the text",
        );
      }
      if (
        type &&
        !type.includes("text/") &&
        !type.includes("json") &&
        !type.includes("xml")
      ) {
        throw new IngestError(`unsupported content type: ${type.split(";")[0]}`);
      }

      const body = await readCapped(res, INGEST_LIMITS.maxBytes);
      const isHtml = type.includes("html") || /^\s*<(!doctype|html)/i.test(body);
      const text = isHtml ? htmlToText(body) : body.trim();

      if (text.length < 200) {
        throw new IngestError(
          "that page had almost no readable text — it may need JavaScript to render",
        );
      }

      return {
        title: isHtml ? titleFrom(body, current.href) : current.pathname.split("/").pop() || current.hostname,
        text,
        finalUrl: current.href,
        bytes: body.length,
      };
    }
    throw new IngestError(`too many redirects (limit ${INGEST_LIMITS.maxRedirects})`);
  } catch (err) {
    if (err instanceof IngestError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new IngestError(`fetch timed out after ${INGEST_LIMITS.timeoutMs / 1000}s`);
    }
    throw new IngestError(`could not fetch: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

// --- Uploaded files ---------------------------------------------------------

const TEXT_EXTENSIONS = new Set([
  "md", "markdown", "txt", "rst", "adoc", "org",
  "ts", "tsx", "js", "jsx", "py", "rb", "go", "rs", "java", "kt", "cs",
  "sql", "sh", "yml", "yaml", "json", "toml", "html", "css",
]);

export function isSupportedUpload(filename: string): boolean {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return TEXT_EXTENSIONS.has(ext);
}

/**
 * Accept an uploaded text file.
 *
 * PDF is deliberately refused rather than half-supported: extracting usable
 * text from one needs a real parser, and silently ingesting the gibberish that
 * naive extraction produces would poison the course without any visible error.
 */
export async function ingestFile(file: File): Promise<IngestedSource> {
  const name = file.name || "upload";
  if (name.toLowerCase().endsWith(".pdf")) {
    throw new IngestError("PDF is not supported yet — paste the text instead");
  }
  if (!isSupportedUpload(name)) {
    throw new IngestError(`unsupported file type: ${name.split(".").pop() ?? "unknown"}`);
  }
  if (file.size > INGEST_LIMITS.maxBytes) {
    throw new IngestError(
      `file is ${Math.round(file.size / 1024)} KB, over the ${Math.round(INGEST_LIMITS.maxBytes / 1024)} KB limit`,
    );
  }

  const text = (await file.text()).trim();
  if (text.length < 20) throw new IngestError("that file is empty");

  return { title: name, text, finalUrl: name, bytes: text.length };
}
