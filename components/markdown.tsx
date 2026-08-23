"use client";

import { useMemo } from "react";
import DOMPurify from "dompurify";
import { marked } from "marked";

/**
 * Tutor prose renders as markdown with HTML sanitized (§15.4).
 *
 * Executable content goes through the widget path, never through here. That
 * split is the point: prose is sanitized precisely because anything that needs
 * to run has a sandboxed route of its own, so there is never a reason to allow
 * script in a message body.
 */
export function Markdown({ children }: { children: string }) {
  const html = useMemo(() => {
    const raw = marked.parse(children, { async: false, breaks: true }) as string;
    return DOMPurify.sanitize(raw, {
      FORBID_TAGS: ["style", "form", "input", "iframe", "object", "embed"],
      FORBID_ATTR: ["style", "onerror", "onload"],
    });
  }, [children]);

  return <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />;
}
