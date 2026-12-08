"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FigureView } from "@/app/actions/course";

/**
 * A figure built in advance (an interactive diagram), framed.
 *
 * Never inlined: the page is model-authored script from creator material, so
 * it runs in an iframe with `sandbox="allow-scripts"` (and the route's own
 * `sandbox` CSP), at an opaque origin with no network. It follows the app's
 * theme by loading the matching page, and fits its height from a message the
 * route injects into the page — read only from this frame's own window.
 */
export function FigureFrame({ figure }: { figure: FigureView }) {
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, () => "dark" as const);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number | null>(null);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow) return;
      const h = (e.data as { agentTutorFigure?: { height?: unknown } })?.agentTutorFigure?.height;
      if (typeof h === "number" && Number.isFinite(h)) {
        setHeight(Math.min(Math.max(Math.round(h), 160), 2400));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const src = theme === "light" ? `${figure.src}?theme=light` : figure.src;

  return (
    <figure className="lesson-figure">
      <iframe
        ref={frameRef}
        key={src}
        src={src}
        title={figure.title}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        loading="lazy"
        className="lesson-figure-frame"
        style={height ? { height } : undefined}
      />
      {/* For assistive tech only. A figure page shows its own title and
          explanation, so a visible caption here said everything twice. */}
      {figure.caption && <figcaption className="sr-only">{figure.caption}</figcaption>}
    </figure>
  );
}

/** The app's resolved theme: an explicit choice, else the system's. */
function currentTheme(): "dark" | "light" {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", onChange);
  return () => {
    observer.disconnect();
    media.removeEventListener("change", onChange);
  };
}
