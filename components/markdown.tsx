"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore, type MouseEvent } from "react";
import DOMPurify from "dompurify";
import { lessonMarked, renderLessonMarkdown } from "@/lib/markdown/lesson-markdown";

/** Nothing to subscribe to: whether a DOM exists does not change after load. */
const noSubscription = () => () => {};

/**
 * Tutor prose renders as markdown with HTML sanitized (§15.4).
 *
 * Executable content goes through the widget path, never through here. That
 * split is the point: prose is sanitized precisely because anything that needs
 * to run has a sandboxed route of its own, so there is never a reason to allow
 * script in a message body.
 *
 * **Sanitizing waits for a DOM.** DOMPurify parses with the browser's own DOM;
 * imported on the server it is a bare factory with `isSupported: false` and no
 * `sanitize` at all. Calling it during SSR threw, which took `/learn` down with
 * a 500 on any reload once the chat held a single tutor reply, and Studio's
 * preview with it. So the server — and the hydration pass, which must match it —
 * render the source as escaped text, and the sanitized HTML replaces it as soon
 * as the component is live in a browser. Unsanitized HTML is never emitted, on
 * either side. A server-side DOM (jsdom) would remove the one-frame swap at the
 * cost of a heavy dependency in the server bundle.
 */
export function Markdown({
  children,
  onRendered,
  inline = false,
}: {
  children: string;
  /** One line of inline markdown in a span: an answer option, a label. */
  inline?: boolean;
  /**
   * Called with the prose element each time sanitized HTML lands in it, for a
   * caller that mounts things into the lesson blocks (course widgets) or
   * reads them (slides). Not called for the escaped server render.
   */
  onRendered?: (root: HTMLDivElement) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const onRenderedRef = useRef(onRendered);
  onRenderedRef.current = onRendered;
  const canSanitize = useSyncExternalStore(
    noSubscription,
    () => DOMPurify.isSupported,
    () => false,
  );

  const html = useMemo(() => {
    if (!canSanitize) return null;
    const raw = inline
      ? (lessonMarked.parseInline(children, { async: false }) as string)
      : renderLessonMarkdown(children);
    return DOMPurify.sanitize(raw, {
      FORBID_TAGS: ["style", "form", "input", "iframe", "object", "embed"],
      FORBID_ATTR: ["style", "onerror", "onload"],
    });
  }, [children, canSanitize, inline]);

  useEffect(() => {
    if (html !== null && rootRef.current) onRenderedRef.current?.(rootRef.current);
  }, [html]);

  if (inline) {
    return html === null ? <span>{children}</span> : <span className="prose-inline" dangerouslySetInnerHTML={{ __html: html }} />;
  }

  if (html === null) {
    return (
      <div className="prose">
        <p className="prose-source">{children}</p>
      </div>
    );
  }
  return <div className="prose" ref={rootRef} onClick={switchTab} dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * Tabs in a `:::tabs` block. The markup arrives as sanitized HTML with no
 * handlers, so one delegated listener switches them: the pressed tab and its
 * panel take `is-active`, their siblings lose it.
 */
function switchTab(e: MouseEvent<HTMLDivElement>) {
  const tab = (e.target as HTMLElement).closest<HTMLElement>(".md-tab[data-tab]");
  const group = tab?.closest(".md-tabs");
  if (!tab || !group) return;
  const at = tab.dataset.tab;
  for (const t of Array.from(group.querySelectorAll<HTMLElement>(":scope > .md-tablist > .md-tab"))) {
    const on = t.dataset.tab === at;
    t.classList.toggle("is-active", on);
    t.setAttribute("aria-selected", String(on));
  }
  for (const p of Array.from(group.querySelectorAll<HTMLElement>(":scope > .md-tab-panel"))) {
    p.classList.toggle("is-active", p.dataset.panel === at);
  }
}
