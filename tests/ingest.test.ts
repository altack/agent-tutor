import { describe, expect, it } from "vitest";
import {
  IngestError,
  htmlToText,
  ingestUrl,
  isBlockedAddress,
  isSupportedUpload,
  pageLinks,
  readPages,
} from "@/lib/course/ingest";

/**
 * The address guard is the security boundary on the ingestion path: a creator
 * supplies a URL and the server fetches it. Get this wrong on a cloud host and
 * the instance metadata endpoint hands out credentials to anyone who can type
 * a URL into a form.
 *
 * These run offline — no fetch is issued for any address that is refused.
 */
describe("SSRF address guard", () => {
  it("blocks loopback", () => {
    for (const ip of ["127.0.0.1", "127.1.2.3", "::1"]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });

  it("blocks the cloud metadata endpoint", () => {
    // The one that matters most: 169.254.169.254 on AWS, GCP and Azure.
    expect(isBlockedAddress("169.254.169.254")).toBe(true);
    expect(isBlockedAddress("169.254.0.1")).toBe(true);
  });

  it("blocks RFC1918 space", () => {
    for (const ip of [
      "10.0.0.1", "10.255.255.255",
      "172.16.0.1", "172.31.255.255",
      "192.168.0.1", "192.168.255.255",
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });

  it("does not over-block the public neighbours of private ranges", () => {
    for (const ip of ["172.15.0.1", "172.32.0.1", "11.0.0.1", "192.167.0.1"]) {
      expect(isBlockedAddress(ip), ip).toBe(false);
    }
  });

  it("blocks carrier-grade NAT, this-network and benchmarking ranges", () => {
    for (const ip of ["100.64.0.1", "100.127.255.255", "0.0.0.0", "198.18.0.1"]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
    expect(isBlockedAddress("100.128.0.1")).toBe(false);
  });

  it("blocks IPv4 smuggled through IPv6 notation", () => {
    // ::ffff:169.254.169.254 reaches metadata just as well as the v4 form.
    expect(isBlockedAddress("::ffff:169.254.169.254")).toBe(true);
    expect(isBlockedAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedAddress("::127.0.0.1")).toBe(true);
  });

  it("blocks IPv6 unique-local and link-local", () => {
    for (const ip of ["fc00::1", "fd12:3456::1", "fe80::1", "fe80::1%eth0"]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });

  it("allows ordinary public addresses", () => {
    for (const ip of ["1.1.1.1", "8.8.8.8", "93.184.216.34", "2606:4700::1111"]) {
      expect(isBlockedAddress(ip), ip).toBe(false);
    }
  });

  it("blocks anything it cannot parse", () => {
    // Unknown shape is not provably safe, so it is refused.
    for (const s of ["", "not-an-ip", "999.1.1.1", "1.2.3", "0x7f.1"]) {
      expect(isBlockedAddress(s), s).toBe(true);
    }
  });
});

describe("URL validation", () => {
  it("refuses non-http schemes without issuing a request", async () => {
    for (const u of [
      "file:///etc/passwd",
      "gopher://example.com/",
      "data:text/plain,hello",
      "ftp://example.com/x",
    ]) {
      await expect(ingestUrl(u), u).rejects.toThrow(IngestError);
    }
  });

  it("refuses a literal private address", async () => {
    await expect(ingestUrl("http://127.0.0.1:5433/")).rejects.toThrow(
      /private address/,
    );
    await expect(ingestUrl("http://169.254.169.254/latest/meta-data/")).rejects.toThrow(
      /private address/,
    );
  });

  it("refuses malformed input", async () => {
    await expect(ingestUrl("not a url")).rejects.toThrow(/valid URL/);
  });
});

describe("HTML extraction", () => {
  it("drops scripts, styles and chrome along with their contents", () => {
    const out = htmlToText(`
      <html><head><style>.a{color:red}</style><script>alert('x')</script></head>
      <body><nav>Home About</nav><p>The real content lives here.</p>
      <footer>© 2026</footer></body></html>`);
    expect(out).toContain("The real content lives here.");
    expect(out).not.toContain("alert");
    expect(out).not.toContain("color:red");
    expect(out).not.toContain("Home About");
  });

  it("keeps headings, lists and code as markdown", () => {
    const out = htmlToText(
      "<h2>Setup</h2><ul><li>First</li><li>Second</li></ul><pre>npm install</pre>",
    );
    expect(out).toContain("## Setup");
    expect(out).toContain("- First");
    expect(out).toContain("```\nnpm install\n```");
  });

  it("decodes entities, including numeric ones", () => {
    expect(htmlToText("<p>a &amp; b &lt; c &#65; &#x42;</p>")).toBe("a & b < c A B");
  });

  it("prefers the main region when the page marks one", () => {
    const noise = "sidebar junk ".repeat(60);
    const body = "This is the actual article body. ".repeat(30);
    const out = htmlToText(`<div>${noise}</div><main><p>${body}</p></main>`);
    expect(out).toContain("This is the actual article body.");
    expect(out).not.toContain("sidebar junk");
  });

  it("collapses runaway whitespace", () => {
    expect(htmlToText("<p>a</p>\n\n\n\n<p>b</p>")).toBe("a\n\nb");
  });
});

describe("upload types", () => {
  it("accepts text and source files", () => {
    for (const f of ["notes.md", "spec.txt", "store.ts", "schema.sql", "a.YAML"]) {
      expect(isSupportedUpload(f), f).toBe(true);
    }
  });

  it("takes PDFs and pictures, and rejects other binaries and anything unrecognised", () => {
    for (const f of ["slides.pdf", "Diagram.PNG", "photo.jpeg", "chart.webp"]) {
      expect(isSupportedUpload(f), f).toBe(true);
    }
    for (const f of ["archive.zip", "drawing.svg", "deck.pptx", "noextension"]) {
      expect(isSupportedUpload(f), f).toBe(false);
    }
  });
});

describe("pages that notes link to", () => {
  it("finds markdown links, autolinks and bare URLs, once each and in order", () => {
    const md = [
      "Read [the guide](https://example.com/guide#setup) first,",
      "then <https://example.org/faq>. Also https://example.com/guide.",
      "See https://en.wikipedia.org/wiki/Queue_(abstract_data_type), and",
      "[the paper](https://example.net/paper.pdf \"PDF\").",
    ].join("\n");
    expect(pageLinks(md)).toEqual([
      "https://example.com/guide",
      "https://example.org/faq",
      "https://en.wikipedia.org/wiki/Queue_(abstract_data_type)",
      "https://example.net/paper.pdf",
    ]);
  });

  it("leaves out pictures, files, code and other schemes", () => {
    const md = [
      "![diagram](https://example.com/flow.png) and ![x](source-image:0123456789abcdef)",
      "[logo](https://example.com/logo.svg) [zip](https://example.com/a.zip)",
      "`curl https://example.com/api` and mailto:someone@example.com",
      "```",
      "fetch('https://example.com/in-code')",
      "```",
      "ftp://example.com/file",
    ].join("\n");
    expect(pageLinks(md)).toEqual([]);
  });

  it("refuses private addresses without fetching, and counts what was left unread", async () => {
    const got = await readPages(
      ["http://127.0.0.1/admin", "http://10.0.0.5/wiki", "http://192.168.1.1/"],
      { limit: 2 },
    );
    expect(got.pages).toEqual([]);
    expect(got.skipped.map((s) => s.url)).toEqual(["http://127.0.0.1/admin", "http://10.0.0.5/wiki"]);
    expect(got.notRead).toBe(1);
  });
});

describe("the same page twice", () => {
  it("treats scheme, www, trailing slash, anchors and host case as the same page", async () => {
    const { pageKey } = await import("@/lib/course/page-key");
    const same = [
      "https://www.Example.com/docs/rls/",
      "http://example.com/docs/rls",
      "https://example.com/docs/rls#policies",
      "  https://example.com/docs/rls  ",
    ];
    expect(new Set(same.map(pageKey)).size).toBe(1);
    expect(pageKey("https://example.com/docs/rls?page=2")).not.toBe(pageKey("https://example.com/docs/rls"));
    expect(pageKey("https://example.com/docs/other")).not.toBe(pageKey("https://example.com/docs/rls"));
    expect(pageKey("ftp://example.com/x")).toBeNull();
    expect(pageKey("not a url")).toBeNull();
  });
});
