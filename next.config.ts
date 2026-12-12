import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";

/**
 * CSP for the learning surface.
 *
 * `connect-src 'self'` is LOAD-BEARING, not belt-and-braces. The spike probed
 * the widget VM from the inside and found `fetch` EXPOSED: the QuickJS sandbox
 * proxies it out through the host, so a model-authored widget has real network
 * egress. `document.cookie`, `window.location` and `localStorage` are all
 * blocked by the VM; `fetch` is not. This header is the only thing standing
 * between an injected widget and an arbitrary third-party origin.
 *
 * `script-src` still carries 'unsafe-inline' because Next bootstraps RSC with
 * inline scripts and we have no nonce middleware yet. That is a real gap, but a
 * different one: it does not weaken the egress containment above.
 * 'wasm-unsafe-eval' is required — the sandbox is QuickJS compiled to WASM.
 */
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'", // widget main.css is injected into the shadow root
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  // Figures only: same-origin pages served by app/api/figure with their own
  // `sandbox` CSP, so a framed figure runs at an opaque origin.
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // @arrow-js/* ship raw TypeScript (`exports: "./src/index.ts"`) with no build
  // output and no .d.ts. Next must transpile them itself or the import fails.
  transpilePackages: ["@arrow-js/core", "@arrow-js/sandbox"],

  // The Docker image runs `node server.js`, not `next start`.
  output: "standalone",

  // Dev only. The same server opened at 127.0.0.1 has its own cookies, so a
  // second account can sign in beside the one on localhost. Without this,
  // Next blocks the page's dev scripts there and nothing hydrates.
  allowedDevOrigins: ["127.0.0.1"],

  // LiteParse is a native addon with PDFium beside it: loaded by Node, never bundled.
  serverExternalPackages: ["postgres", "@boxlite-ai/boxlite", "@llamaindex/liteparse"],

  experimental: {
    serverActions: {
      // Create uploads go through a server action: a 30 MB PDF plus a few
      // smaller files, with room for the multipart overhead.
      bodySizeLimit: "48mb",
    },
  },

  async headers() {
    return [
      {
        source: "/learn/:path*",
        headers: [
          { key: "Content-Security-Policy", value: CSP },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        // The streaming turn. `nosniff` is not optional here — without it some
        // intermediaries buffer the whole body and token streaming silently
        // degrades to a long pause followed by a wall of text (§11.2).
        source: "/api/session/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Cache-Control", value: "no-cache, no-transform" },
        ],
      },
    ];
  },
};

export default nextConfig;
