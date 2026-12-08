"use client";

import { useMemo, useSyncExternalStore } from "react";
import DOMPurify from "dompurify";
import { marked } from "marked";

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
export function Markdown({ children }: { children: string }) {
  const canSanitize = useSyncExternalStore(
    noSubscription,
    () => DOMPurify.isSupported,
    () => false,
  );

  const html = useMemo(() => {
    if (!canSanitize) return null;
    const raw = marked.parse(children, { async: false, breaks: true }) as string;
    return DOMPurify.sanitize(raw, {
      FORBID_TAGS: ["style", "form", "input", "iframe", "object", "embed"],
      FORBID_ATTR: ["style", "onerror", "onload"],
    });
  }, [children, canSanitize]);

  if (html === null) {
    return (
      <div className="prose">
        <p className="prose-source">{children}</p>
      </div>
    );
  }
  return <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />;
}
