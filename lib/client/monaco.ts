/**
 * Monaco, self-hosted and cut down to what an exercise needs.
 *
 * Three constraints shape this file, and all three are load-bearing:
 *
 * 1. **CSP.** `/learn` ships `script-src 'self'` and `connect-src 'self'`. The
 *    usual Monaco integration (`@monaco-editor/react`) fetches the AMD loader
 *    from a CDN by default, which that header refuses. Everything here is
 *    bundled and same-origin, including the worker.
 *
 * 2. **Package layout.** monaco-editor 0.56 rewrote its `exports` map: the
 *    entry point is `esm/vs/index.js` and the old `monaco-editor/esm/vs/...`
 *    deep paths no longer resolve — `./*` maps to `./esm/vs/*.js`, so the
 *    subpath is `monaco-editor/editor/editor.api.js`. Importing the package
 *    root instead would pull in all 84 language definitions plus the four
 *    language services, whose workers we do not ship.
 *
 * 3. **No language service.** Exercise code imports `@ngrx/signals`, which does
 *    not exist in the browser. A TypeScript service would underline every one
 *    of those imports in red and be *wrong* about it — worse than no
 *    diagnostics, because the learner cannot tell our noise from their bug. So
 *    this registers the Monarch tokenizer for syntax colour and nothing else.
 *    Grading is the sandbox's job and the sandbox has the real dependencies.
 */
import type * as Monaco from "monaco-editor/editor/editor.api.js";

export type MonacoApi = typeof Monaco;

let loading: Promise<MonacoApi> | null = null;

/**
 * Load Monaco once per page. Concurrent callers share the promise — two
 * exercises visible at once must not race two copies of the editor runtime
 * into the same `MonacoEnvironment`.
 */
export function loadMonaco(): Promise<MonacoApi> {
  loading ??= (async () => {
    // The worker has to be in place BEFORE the API module initialises its
    // services, or the first thing that wants one falls back to the AMD loader
    // and hits the CSP.
    self.MonacoEnvironment = {
      getWorker: () =>
        new Worker(
          new URL("monaco-editor/editor/editor.worker.js", import.meta.url),
          { type: "module" },
        ),
    };

    const monaco = await import("monaco-editor/editor/editor.api.js");

    // `editor.api` is the API surface and the core widget — no editing
    // behaviour. Each import below is one thing a learner will reach for and
    // find missing otherwise. Adding to this list is cheap; importing the
    // package root to get them all is not.
    await Promise.all([
      import("monaco-editor/editor/browser/coreCommands.js"),
      import("monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js"),
      import("monaco-editor/editor/contrib/clipboard/browser/clipboard.js"),
      import("monaco-editor/editor/contrib/comment/browser/comment.js"),
      import("monaco-editor/editor/contrib/contextmenu/browser/contextmenu.js"),
      import("monaco-editor/editor/contrib/cursorUndo/browser/cursorUndo.js"),
      import("monaco-editor/editor/contrib/find/browser/findController.js"),
      import("monaco-editor/editor/contrib/indentation/browser/indentation.js"),
      import("monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js"),
      import("monaco-editor/editor/contrib/multicursor/browser/multicursor.js"),
      import("monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js"),
      // Monarch tokenizers only. `languages/features/*` is where the language
      // services live, and those are the ones that would want their own worker.
      import("monaco-editor/languages/definitions/typescript/register.js"),
      import("monaco-editor/languages/definitions/javascript/register.js"),
    ]);

    applyTheme(monaco);
    return monaco;
  })();

  return loading;
}

/** `--surface` etc., resolved against the live document. */
function token(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return /^#[0-9a-f]{3,8}$/i.test(value) ? value : fallback;
}

const THEME = "agent-tutor";

/**
 * Define the editor theme from whatever the design tokens currently resolve to,
 * and apply it.
 *
 * ONE theme, redefined on every change, rather than a light one and a dark one
 * defined up front. Tokens are CSS custom properties on `:root`, so at any
 * moment the document only answers for the mode it is actually in — building
 * both themes at load would give the dark theme light colours and the learner a
 * white editor on a dark page. Redefining the active theme repaints in place.
 *
 * Syntax colour is deliberately monochrome plus the one brand accent. The house
 * rule is that evergreen is the only decorative hue and amber and crimson mean
 * real state — and lesson code blocks in `.prose` are unhighlighted, so a
 * rainbow editor two inches below them would read as a different product.
 */
export function applyTheme(monaco: MonacoApi): void {
  const dark = prefersDark();
  const ink = token("--ink", dark ? "#f2efe9" : "#17150f");
  const ink2 = token("--ink-2", dark ? "#b3aca2" : "#55504a");
  const ink3 = token("--ink-3", dark ? "#8b857b" : "#837c72");
  const accent = token("--accent", dark ? "#5fb894" : "#0f6b4a");
  const line = token("--line", dark ? "#302d2a" : "#e3dfd8");
  const surface = token("--surface-2", dark ? "#211f1d" : "#f4f2ee");

  // Monaco wants bare hex in `rules` and `#`-prefixed hex in `colors`.
  const bare = (hex: string) => hex.replace("#", "");

  monaco.editor.defineTheme(THEME, {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: [
      { token: "", foreground: bare(ink) },
      { token: "comment", foreground: bare(ink3), fontStyle: "italic" },
      { token: "keyword", foreground: bare(accent) },
      { token: "type", foreground: bare(accent) },
      { token: "type.identifier", foreground: bare(accent) },
      { token: "string", foreground: bare(ink2) },
      { token: "number", foreground: bare(ink2) },
      { token: "delimiter", foreground: bare(ink3) },
    ],
    colors: {
      "editor.background": surface,
      "editor.foreground": ink,
      "editorLineNumber.foreground": ink3,
      "editorLineNumber.activeForeground": ink,
      "editorIndentGuide.background1": line,
      "editorCursor.foreground": accent,
      "editorWidget.background": surface,
      "editorWidget.border": line,
      "input.background": surface,
      "input.foreground": ink,
    },
  });
  monaco.editor.setTheme(THEME);
}

function prefersDark(): boolean {
  const explicit = document.documentElement.dataset.theme;
  if (explicit === "dark") return true;
  if (explicit === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/**
 * Call `onChange` whenever the resolved mode flips, by either route: the
 * toggle writes `data-theme` on `<html>`, and "system" is no attribute at all
 * plus whatever the OS says. Returns an unsubscribe.
 */
export function watchTheme(onChange: () => void): () => void {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  media.addEventListener("change", onChange);
  return () => {
    observer.disconnect();
    media.removeEventListener("change", onChange);
  };
}

export const EDITOR_THEME = THEME;
